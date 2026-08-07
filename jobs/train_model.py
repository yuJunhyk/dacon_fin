"""트랙 B 모델 학습: 10영업일 내 투자경고 지정 전이 확률 (XGBoost + isotonic 보정 + SHAP).

- 학습 2021~2024 / 검증 2025H1(조기종료·보정) / 테스트 2025H2(최종 평가)
- 심사 방어의 핵심: 규칙 근접도(prox_max) 단독 베이스라인 대비 성능 우위를 수치로 남긴다
- 산출물: model/xgb_model.json, model/isotonic.pkl, model/feature_list.json, model/metrics.json

실행: .venv/bin/python jobs/train_model.py
"""

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap
import xgboost as xgb
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

BASE_DIR = Path(__file__).resolve().parent.parent
FEAT_DIR = BASE_DIR / "data" / "features"
MODEL_DIR = BASE_DIR / "model"

META_COLS = [
    "date",
    "di",
    "issue_code",
    "issue_name",
    "market",
    "close",
    "label",
    "label_censored",
]
GRADE_THRESHOLDS = {
    "high": 0.30,
    "elevated": 0.10,
}  # 보정 확률 기준 3등급 컷(높음/유의/낮음)


def load_split(name: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series]:
    df = pd.read_parquet(FEAT_DIR / f"{name}.parquet")
    features = [c for c in df.columns if c not in META_COLS]
    return df, df[features], df["label"]


def evaluate(y: pd.Series, score: np.ndarray) -> dict:
    return {
        "pr_auc": round(float(average_precision_score(y, score)), 4),
        "roc_auc": round(float(roc_auc_score(y, score)), 4),
        "base_rate": round(float(y.mean()), 4),
    }


def main() -> int:
    MODEL_DIR.mkdir(exist_ok=True)
    train_df, X_train, y_train = load_split("train")
    valid_df, X_valid, y_valid = load_split("valid")
    test_df, X_test, y_test = load_split("test")
    features = list(X_train.columns)
    print(
        f"학습 {len(X_train):,} / 검증 {len(X_valid):,} / 테스트 {len(X_test):,}행, 피처 {len(features)}개"
    )

    model = xgb.XGBClassifier(
        n_estimators=1000,
        learning_rate=0.05,
        max_depth=5,
        min_child_weight=5,
        subsample=0.8,
        colsample_bytree=0.8,
        reg_lambda=2.0,
        objective="binary:logistic",
        eval_metric="aucpr",
        early_stopping_rounds=50,
        tree_method="hist",
        random_state=42,
    )
    model.fit(X_train, y_train, eval_set=[(X_valid, y_valid)], verbose=False)
    print(f"조기종료: best_iteration={model.best_iteration}")

    raw_valid = model.predict_proba(X_valid)[:, 1]
    raw_test = model.predict_proba(X_test)[:, 1]

    # 확률 보정 (검증 세트로 적합 → 테스트에 적용)
    iso = IsotonicRegression(out_of_bounds="clip")
    iso.fit(raw_valid, y_valid)
    cal_test = iso.predict(raw_test)

    metrics = {
        "model": {
            "valid": evaluate(y_valid, raw_valid),
            "test": evaluate(y_test, raw_test),
            "test_brier_calibrated": round(
                float(brier_score_loss(y_test, cal_test)), 4
            ),
            "best_iteration": int(model.best_iteration),
        },
        # "그거 if문이면 되잖아" 방어: 규칙 단독 점수와의 비교
        "baselines_test": {
            "rule_proximity_only": evaluate(y_test, X_test["prox_max"].fillna(-1)),
            "ret_5d_only": evaluate(y_test, X_test["ret_5d"].fillna(-999)),
            "alert_active_only": evaluate(y_test, X_test["alert_active"]),
        },
    }

    # 3등급 컷 성능 (보정 확률 기준)
    grades = {}
    for name, thr in GRADE_THRESHOLDS.items():
        pick = cal_test >= thr
        grades[name] = {
            "threshold": thr,
            "coverage": round(float(pick.mean()), 4),
            "precision": round(float(y_test[pick].mean()), 4) if pick.any() else None,
            "recall": round(float(y_test[pick].sum() / y_test.sum()), 4),
        }
    metrics["grades_test"] = grades

    # SHAP 전역 중요도 (테스트 표본) — F2 설명 카드의 기반
    sample = X_test.sample(min(3000, len(X_test)), random_state=42)
    explainer = shap.TreeExplainer(model)
    shap_values = explainer.shap_values(sample)
    importance = pd.Series(
        np.abs(shap_values).mean(axis=0), index=features
    ).sort_values(ascending=False)
    metrics["shap_top10"] = {
        k: round(float(v), 4) for k, v in importance.head(10).items()
    }

    model.get_booster().save_model(MODEL_DIR / "xgb_model.json")
    joblib.dump(iso, MODEL_DIR / "isotonic.pkl")
    (MODEL_DIR / "feature_list.json").write_text(
        json.dumps(features, ensure_ascii=False, indent=2)
    )
    (MODEL_DIR / "metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2)
    )

    print(json.dumps(metrics, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""서빙 캐시 빌드 (야간 배치 역할) — 데모는 이 캐시만으로 오프라인 동작한다.

산출물(data/cache/):
- snapshots.parquet : as_of별 전 종목 피처+보정확률+등급+상태+신호등
- shap.parquet      : as_of별 종목당 SHAP 상위 5개 (보정확률 기여 %p)
- windows.parquet   : as_of별 종목당 최근 70영업일 종가·등락률 (차트/What-if용)
- presets.json      : 데모 프리셋 3종 (실사례 날짜 고정 + 에필로그)
- board.json        : as_of별 경보 보드 (신규 지정·예고, 과열 상위 20)

실행: .venv/bin/python jobs/build_serving_cache.py
"""

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap as shap_lib
import xgboost as xgb

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR / "jobs"))
sys.path.insert(0, str(BASE_DIR / "backend"))
import build_features as bf  # noqa: E402
from rules_engine import resolve_signal, resolve_stage  # noqa: E402

CACHE_DIR = BASE_DIR / "data" / "cache"
MODEL_DIR = BASE_DIR / "model"
RAW_DIR = BASE_DIR / "data" / "raw"
GRADE_HIGH, GRADE_ELEVATED = 0.30, 0.10
WINDOW_TD = 70
CALM_PRESET_CODE = "005930"  # 삼성전자


def sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def pick_presets(cal: np.ndarray, di_map: dict, df: pd.DataFrame) -> list[dict]:
    """2026년 실사례에서 프리셋 3종을 선정한다."""
    caution = pd.read_csv(RAW_DIR / "alerts_caution.csv", dtype={"issue_code": str})
    warning = pd.read_csv(RAW_DIR / "alerts_warning.csv", dtype={"issue_code": str})
    to_ymd = lambda s: str(s).replace("-", "")  # noqa: E731

    alerts = caution[
        caution["alert_type"].str.contains("지정예고", na=False)
        & (caution["designated_date"] >= "2026-01-01")
    ]
    warn26 = warning[warning["designated_date"] >= "2026-01-01"]

    # 스냅샷 조회용 룩업 — 프리셋은 반드시 as_of에 시세가 존재해야 한다(장기 거래정지 종목 배제)
    lookup = df.set_index(["issue_code", "di"])[["close", "issue_name", "prox_max"]]

    def row_at(code: str, di: int):
        try:
            r = lookup.loc[(code, di)]
            return r if pd.notna(r["close"]) else None
        except KeyError:
            return None

    # ① 지정예고 → 며칠 뒤 실제 지정된 사례 (예고 상태 시점을 as_of로)
    #    가격 급등형 예고(근접도 높음)를 우선한다 — 불건전요건 유형은 게이지가 낮아 데모 부적합
    best_alert = None
    for _, a in alerts.iterrows():
        a_di = di_map.get(to_ymd(a["designated_date"]))
        if a_di is None:
            continue
        w = warn26[
            (warn26["issue_code"] == a["issue_code"])
            & (warn26["designated_date"] > a["designated_date"])
        ]
        if w.empty:
            continue
        w_di = di_map.get(to_ymd(w.iloc[0]["designated_date"]))
        if w_di is None or not (3 <= w_di - a_di <= 10):
            continue
        row = row_at(a["issue_code"], a_di)
        if row is None:
            continue
        prox = float(row["prox_max"]) if pd.notna(row["prox_max"]) else 0.0
        cand = {
            "code": a["issue_code"],
            "name": row["issue_name"],
            "a_di": a_di,
            "gap": w_di - a_di,
            "warn_date": w.iloc[0]["designated_date"],
            "prox": prox,
        }
        if best_alert is None or (prox, a_di) > (
            best_alert["prox"],
            best_alert["a_di"],
        ):
            best_alert = cand

    # ② 투자경고 지정 중 사례 (지정 2영업일 뒤를 as_of로, 해제 전 + 시세 존재)
    best_warn = None
    for _, w in warn26.sort_values("designated_date", ascending=False).iterrows():
        w_di = di_map.get(to_ymd(w["designated_date"]))
        if w_di is None or w_di + 2 >= len(cal):
            continue
        released = str(w["released_date"])
        r_di = di_map.get(to_ymd(released)) if released[:4].isdigit() else len(cal) - 1
        row = row_at(w["issue_code"], w_di + 2)
        if r_di is not None and w_di + 2 < r_di and row is not None:
            best_warn = {
                "code": w["issue_code"],
                "name": row["issue_name"],
                "as_di": w_di + 2,
                "warn_date": w["designated_date"],
                "released": released,
            }
            break

    calm_row = row_at(CALM_PRESET_CODE, len(cal) - 1)
    presets = [
        {
            "id": "calm",
            "label": "평온한 대형주",
            "issue_code": CALM_PRESET_CODE,
            "issue_name": (
                calm_row["issue_name"] if calm_row is not None else CALM_PRESET_CODE
            ),
            "as_of": str(cal[-1]),
            "description": "지정 요건과 거리가 먼 정상 상태 — 신호등의 '파란불' 기준선",
            "epilogue": "",
        }
    ]
    if best_alert:
        presets.append(
            {
                "id": "alert",
                "label": "지정예고 상태 (데모 하이라이트)",
                "issue_code": best_alert["code"],
                "issue_name": best_alert["name"],
                "as_of": str(cal[best_alert["a_di"]]),
                "description": "투자경고 지정예고가 공표된 직후 시점 — 요건 근접도와 전이 확률이 치솟은 상태",
                "epilogue": f"이 시점에서 {best_alert['gap']}영업일 뒤({best_alert['warn_date']}) 실제로 투자경고에 지정됐습니다.",
            }
        )
    if best_warn:
        presets.append(
            {
                "id": "warning",
                "label": "투자경고 지정 중",
                "issue_code": best_warn["code"],
                "issue_name": best_warn["name"],
                "as_of": str(cal[best_warn["as_di"]]),
                "description": f"투자경고 지정({best_warn['warn_date']}) 이틀 뒤 — 거래 제약이 발동 중인 상태",
                "epilogue": f"해제일: {best_warn['released']}",
            }
        )
    return presets


def main() -> int:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    print("피처 파이프라인 재실행(전 종목)...")
    prices = bf.load_prices()
    df, cal = bf.build_grid(prices)
    df = bf.add_price_features(df)
    df = bf.add_index_features(df)
    df = bf.add_alert_features(df, cal)
    di_map = {d: i for i, d in enumerate(cal)}

    # 투자위험 지정 중 플래그 (스냅샷 표시용)
    risk = pd.read_csv(RAW_DIR / "alerts_risk.csv", dtype={"issue_code": str})
    risk_eps = []
    for _, r in risk.iterrows():
        s = di_map.get(str(r["designated_date"]).replace("-", ""))
        rel = str(r["released_date"])
        e = di_map.get(rel.replace("-", "")) if rel[:4].isdigit() else len(cal) - 1
        if s is not None:
            risk_eps.append((r["issue_code"], s, e if e is not None else len(cal) - 1))

    presets = pick_presets(cal, di_map, df)
    as_of_dis = sorted({len(cal) - 1} | {di_map[p["as_of"]] for p in presets})
    print(f"스냅샷 시점: {[str(cal[i]) for i in as_of_dis]}")

    # 과거 투자경고 지정 후 경로 통계 — "얼마나 위험한 상태인가"를 사실(과거 통계)로 보여주는 근거
    adj_lookup = df.set_index(["issue_code", "di"])["adj_close"]
    warning_csv_all = pd.read_csv(
        RAW_DIR / "alerts_warning.csv", dtype={"issue_code": str}
    )
    rets_10td = []
    for _, w in warning_csv_all.iterrows():
        s_di = di_map.get(str(w["designated_date"]).replace("-", ""))
        if s_di is None or s_di + 10 >= len(cal):
            continue
        try:
            p0 = adj_lookup.loc[(w["issue_code"], s_di)]
            p1 = adj_lookup.loc[(w["issue_code"], s_di + 10)]
        except KeyError:
            continue
        if pd.notna(p0) and pd.notna(p1) and p0 > 0:
            rets_10td.append(float(p1 / p0 - 1) * 100)
    stats = {
        "warning_after_10td": {
            "count": len(rets_10td),
            "median_ret_pct": round(float(np.median(rets_10td)), 2),
            "mean_ret_pct": round(float(np.mean(rets_10td)), 2),
            "negative_share": round(float(np.mean([r < 0 for r in rets_10td])), 4),
            "period": f"{str(cal[0])[:4]}~{str(cal[-1])[:4]}",
            "note_ko": "과거 투자경고 지정 종목의 지정일 이후 10영업일 수익률 분포(수정주가 기준). 미래 수익률 예측이 아닌 과거 통계입니다.",
        }
    }
    (CACHE_DIR / "stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2)
    )
    print(
        f"지정 후 통계: {len(rets_10td)}건, 중앙값 {stats['warning_after_10td']['median_ret_pct']}%, 하락 비율 {stats['warning_after_10td']['negative_share']:.0%}"
    )

    booster = xgb.Booster()
    booster.load_model(MODEL_DIR / "xgb_model.json")
    iso = joblib.load(MODEL_DIR / "isotonic.pkl")
    features = json.loads((MODEL_DIR / "feature_list.json").read_text())
    explainer = shap_lib.TreeExplainer(booster)

    caution_csv = pd.read_csv(RAW_DIR / "alerts_caution.csv", dtype={"issue_code": str})
    warning_csv = pd.read_csv(RAW_DIR / "alerts_warning.csv", dtype={"issue_code": str})

    snap_frames, shap_frames, win_frames, board = [], [], [], {}
    for di in as_of_dis:
        as_of = str(cal[di])
        cross = df[df["di"] == di].copy()
        cross = cross[cross["close"].notna()]
        X = cross[features]
        margin = booster.predict(
            xgb.DMatrix(X, feature_names=features), output_margin=True
        )
        prob = iso.predict(sigmoid(margin))
        cross["prob"] = prob
        cross["grade"] = np.select(
            [prob >= GRADE_HIGH, prob >= GRADE_ELEVATED], ["high", "elevated"], "low"
        )

        in_risk = {c for c, s, e in risk_eps if s <= di <= e}
        cross["in_risk"] = cross["issue_code"].isin(in_risk)
        cross["stage"] = [
            resolve_stage(bool(w), bool(r), bool(a), c)
            for w, r, a, c in zip(
                cross["in_warning"],
                cross["in_risk"],
                cross["alert_active"],
                cross["caution_cnt_15d"],
            )
        ]
        cross["signal"] = [
            resolve_signal(s, p if pd.notna(p) else 0)
            for s, p in zip(cross["stage"], cross["prox_max"])
        ]

        # SHAP 상위 5 — 보정확률 공간의 기여(%p)로 변환
        sv = explainer.shap_values(X)
        p_full = iso.predict(sigmoid(margin))
        order = np.argsort(-np.abs(sv), axis=1)[:, :5]
        rows = []
        codes = cross["issue_code"].to_numpy()
        Xv = X.to_numpy()
        for i in range(len(cross)):
            for rank, j in enumerate(order[i]):
                p_wo = iso.predict(sigmoid(np.array([margin[i] - sv[i, j]])))[0]
                rows.append(
                    (
                        as_of,
                        codes[i],
                        rank,
                        features[j],
                        float(Xv[i, j]) if np.isfinite(Xv[i, j]) else None,
                        round(float((p_full[i] - p_wo) * 100), 2),
                    )
                )
        shap_frames.append(
            pd.DataFrame(
                rows,
                columns=["as_of", "issue_code", "rank", "feature", "value", "delta_pp"],
            )
        )

        keep = [
            "issue_code",
            "issue_name",
            "market",
            "close",
            "ret_1d",
            "prob",
            "grade",
            "stage",
            "signal",
            "in_warning",
            "in_risk",
            "alert_active",
            "days_since_alert",
            "caution_cnt_15d",
        ] + features
        keep = list(dict.fromkeys(keep))
        snap = cross[keep].copy()
        snap.insert(0, "as_of", as_of)
        snap_frames.append(snap)

        win = df[(df["di"] > di - WINDOW_TD) & (df["di"] <= di) & df["close"].notna()][
            ["issue_code", "date", "close", "adj_close", "ret_1d"]
        ].copy()
        win.insert(0, "as_of", as_of)
        win_frames.append(win)

        dash = f"{as_of[:4]}-{as_of[4:6]}-{as_of[6:]}"
        names = snap.set_index("issue_code")["issue_name"]
        nw = warning_csv[warning_csv["designated_date"] == dash][
            ["issue_code", "issue_name", "designated_date"]
        ]
        na = caution_csv[
            (caution_csv["designated_date"] == dash)
            & caution_csv["alert_type"].str.contains("지정예고", na=False)
        ][["issue_code", "issue_name", "designated_date"]]
        top = snap[snap["prox_max"].notna()].nlargest(20, "prox_max")
        board[as_of] = {
            "as_of": as_of,
            "new_warnings": nw.to_dict("records"),
            "new_alerts": na.to_dict("records"),
            "top_proximity": [
                {
                    "issue_code": r.issue_code,
                    "issue_name": r.issue_name,
                    "market": r.market,
                    "close": None if pd.isna(r.close) else float(r.close),
                    "change_pct": (
                        None if pd.isna(r.ret_1d) else round(float(r.ret_1d), 2)
                    ),
                    "prox_max": round(float(r.prox_max), 3),
                    "signal": r.signal,
                    "prob_grade": r.grade,
                }
                for r in top.itertuples()
            ],
        }
        print(
            f"  {as_of}: 종목 {len(snap):,} / 신규 경고 {len(nw)} / 신규 예고 {len(na)}"
        )

    pd.concat(snap_frames, ignore_index=True).to_parquet(
        CACHE_DIR / "snapshots.parquet", index=False
    )
    pd.concat(shap_frames, ignore_index=True).to_parquet(
        CACHE_DIR / "shap.parquet", index=False
    )
    pd.concat(win_frames, ignore_index=True).to_parquet(
        CACHE_DIR / "windows.parquet", index=False
    )
    (CACHE_DIR / "presets.json").write_text(
        json.dumps(presets, ensure_ascii=False, indent=2)
    )
    (CACHE_DIR / "board.json").write_text(
        json.dumps(board, ensure_ascii=False, indent=2)
    )
    print("캐시 저장 완료:", *[p.name for p in sorted(CACHE_DIR.iterdir())])
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""테마주 과열 신호등 — FastAPI 백엔드.

서빙 캐시(data/cache/*)를 기동 시 메모리에 올려 오프라인으로 동작한다(데모 필수 경로).
사실 정보는 rules_krx.json / krx_restrictions.json / 캐시에서만 나오며,
LLM(/api/chat)은 설명·안내 전용이다 — 키가 없으면 규칙 기반 폴백으로 응답한다.

실행: .venv/bin/uvicorn backend.main:app --port 8000
"""

import json
import os
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import xgboost as xgb
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend import rules_engine, shap_text

BASE_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = BASE_DIR / "data" / "cache"
MODEL_DIR = BASE_DIR / "model"
load_dotenv(BASE_DIR / ".env")

DISCLAIMER = json.loads(
    (BASE_DIR / "data" / "krx_restrictions.json").read_text(encoding="utf-8")
)["disclaimer_ko"]
BASIS_BADGE = "전일 종가 기준"
STAGE_KO = {
    "normal": "정상",
    "caution": "투자주의 이력",
    "warning_alert": "투자경고 지정예고",
    "warning": "투자경고",
    "risk": "투자위험",
}

# ---- 캐시 로드 (기동 시 1회) ----
SNAPSHOTS = pd.read_parquet(CACHE_DIR / "snapshots.parquet")
SHAP = pd.read_parquet(CACHE_DIR / "shap.parquet")
WINDOWS = pd.read_parquet(CACHE_DIR / "windows.parquet").sort_values("date")
PRESETS = json.loads((CACHE_DIR / "presets.json").read_text(encoding="utf-8"))
BOARD = json.loads((CACHE_DIR / "board.json").read_text(encoding="utf-8"))
LATEST = max(BOARD.keys())
METRICS = json.loads((MODEL_DIR / "metrics.json").read_text(encoding="utf-8"))
FEATURES = json.loads((MODEL_DIR / "feature_list.json").read_text(encoding="utf-8"))
BOOSTER = xgb.Booster()
BOOSTER.load_model(MODEL_DIR / "xgb_model.json")
ISO = joblib.load(MODEL_DIR / "isotonic.pkl")

SNAP_IDX = SNAPSHOTS.set_index(["as_of", "issue_code"])
# 검색 인덱스: 최신 스냅샷 종목만 (캐시 기반 서빙이라 검색 대상도 캐시 내 종목으로 한정)
SEARCH_POOL = (
    SNAPSHOTS[SNAPSHOTS["as_of"] == LATEST][
        [
            "issue_code",
            "issue_name",
            "market",
            "close",
            "ret_1d",
            "signal",
            "stage",
            "grade",
        ]
    ]
    .dropna(subset=["issue_name"])
    .reset_index(drop=True)
)
# 관심종목 일괄 조회 상한 — 프론트의 저장 상한과 같은 값을 쓴다
WATCHLIST_MAX = 20
STATS_PATH = CACHE_DIR / "stats.json"
STATS = (
    json.loads(STATS_PATH.read_text(encoding="utf-8")) if STATS_PATH.exists() else {}
)
HIGH_PRECISION = METRICS["grades_test"]["high"]["precision"]
BASE_RATE = METRICS["model"]["test"]["base_rate"]
# 화면에는 한 줄만 보이고, 근거 수치는 툴팁(grade_detail)으로 접어 둔다.
# 정밀도·기저율은 심사에서 모델 성능을 방어하는 근거라 지우지 않고 옮기기만 한다.
GRADE_MEANING = (
    f"'높음'이 뜬 종목 100개 중 약 {HIGH_PRECISION * 100:.0f}개가 실제로 지정됐어요."
)
GRADE_DETAIL = (
    f"학습에 쓰지 않은 2025년 하반기 기준입니다. '높음' 등급의 정밀도는 {HIGH_PRECISION:.0%}이고, "
    f"같은 기간 전체 관심권 종목의 지정 비율(기저율)은 {BASE_RATE:.1%}입니다."
)

app = FastAPI(title="테마주 과열 신호등 API")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)


def resolve_as_of(as_of: str | None) -> str:
    return LATEST if not as_of or as_of == "latest" else as_of


def get_row(issue_code: str, as_of: str) -> pd.Series:
    try:
        return SNAP_IDX.loc[(as_of, issue_code)]
    except KeyError:
        raise HTTPException(404, f"{as_of} 기준 {issue_code} 데이터가 없습니다")


def rescale_to_actual(adj: list[float], actual_close) -> list[float]:
    """수정주가 시계열을 as_of 당일 실제 종가에 맞춰 재정박한다.

    adj_close는 데이터 마지막 날 종가에 정박해 과거를 소급 조정한 값이다. 그래서 과거
    시점을 조회하면 그날 존재하지도 않았던 이후 권리변동 스케일이 나온다 — 900100은
    2026-06-23 10:1 병합 탓에 4월 종가가 474원이 아니라 4,739원으로 표시됐다.
    권리락 왜곡 제거라는 목적은 비율에서 나오므로, 전체에 상수를 곱해도 수익률·근접도·
    모델 피처는 값이 그대로다. 표시되는 절대가만 그날 실제 가격으로 돌아온다.
    """
    if not adj:
        return adj
    last = adj[-1]
    if pd.isna(last) or last <= 0 or pd.isna(actual_close) or float(actual_close) <= 0:
        return adj  # 정박 기준이 없으면 원래 값을 그대로 둔다
    factor = float(actual_close) / float(last)
    return [c * factor for c in adj]


def get_closes(issue_code: str, as_of: str) -> list[float]:
    part = WINDOWS[(WINDOWS["as_of"] == as_of) & (WINDOWS["issue_code"] == issue_code)]
    # 규칙 판정·차트는 수정주가 기준 (권리락 왜곡 제거) + as_of 당일 종가로 재정박
    adj = part["adj_close"].tolist()
    return rescale_to_actual(adj, get_row(issue_code, as_of)["close"])


@app.get("/api/presets")
def presets():
    return PRESETS


@app.get("/api/search")
def search(q: str = ""):
    """종목명 부분일치 / 종목코드 전방일치 검색 (최신 스냅샷 종목 한정, 최대 10건)."""
    q = q.strip()
    if len(q) < 1:
        return {"as_of": LATEST, "results": []}
    if q.isdigit():
        mask = SEARCH_POOL["issue_code"].str.startswith(q)
    else:
        mask = SEARCH_POOL["issue_name"].str.contains(q, case=False, regex=False)
    hits = SEARCH_POOL[mask].head(10)
    return {
        "as_of": LATEST,
        "results": [
            {
                "issue_code": r.issue_code,
                "issue_name": r.issue_name,
                "market": r.market,
                "close": None if pd.isna(r.close) else float(r.close),
                "change_pct": None if pd.isna(r.ret_1d) else round(float(r.ret_1d), 2),
                "signal": r.signal,
                "stage": r.stage,
                "grade": r.grade,
            }
            for r in hits.itertuples()
        ],
    }


@app.get("/api/watchlist")
def watchlist(codes: str = ""):
    """관심종목 일괄 조회 — 종목코드를 콤마로 이어 보내면 최신 스냅샷 요약을 한 번에 돌려준다.

    관심종목 자체는 브라우저(localStorage)에만 있고 서버는 저장하지 않는다.
    이 엔드포인트는 코드 목록을 받아 조회만 하며, 누가 무엇을 담았는지 기록하지 않는다.
    """
    wanted: list[str] = []
    for raw in codes.split(","):
        code = raw.strip()
        if code and code not in wanted:
            wanted.append(code)
    wanted = wanted[:WATCHLIST_MAX]
    if not wanted:
        return {"as_of": LATEST, "items": [], "missing": []}

    latest = SNAPSHOTS[SNAPSHOTS["as_of"] == LATEST]
    by_code = {
        r.issue_code: r for r in latest[latest["issue_code"].isin(wanted)].itertuples()
    }
    items = [
        {
            "issue_code": r.issue_code,
            "issue_name": r.issue_name,
            "market": r.market,
            "close": None if pd.isna(r.close) else float(r.close),
            "change_pct": None if pd.isna(r.ret_1d) else round(float(r.ret_1d), 2),
            "signal": r.signal,
            "stage": r.stage,
            "prob_grade": r.grade,
            "prob": round(float(r.prob), 4),
            "prox_max": None if pd.isna(r.prox_max) else round(float(r.prox_max), 4),
        }
        for r in (by_code[c] for c in wanted if c in by_code)
    ]
    return {
        "as_of": LATEST,
        "items": items,
        "missing": [c for c in wanted if c not in by_code],
    }


@app.get("/api/stages")
def stages():
    """시장경보 5단계 사다리 — 단계별 제약(원문)과 지정예고 요건. 수치는 전부 JSON 원문."""
    order = ["normal", "caution", "warning_alert", "warning", "risk"]
    rest_stages = rules_engine.RESTRICTIONS["stages"]
    out = []
    for s in order:
        info = rest_stages.get(s, {})
        entry = {
            "stage": s,
            "name_ko": STAGE_KO.get(s, s),
            "restrictions": [r["name_ko"] for r in info.get("restrictions", [])],
            "restrictions_detail": info.get("restrictions", []),
            "note_ko": info.get("note_ko"),
            "halt_trigger": info.get("halt_trigger"),
        }
        if s == "normal":
            entry["note_ko"] = "경보 이력이 없는 상태입니다. 거래 제약이 없습니다."
        if s == "warning_alert":
            entry["alert_rules"] = [
                {"name_ko": r["name_ko"], "description_ko": r["description_ko"]}
                for r in rules_engine.RULES["warning_alert_rules"]
            ]
            entry["designation_ko"] = rules_engine.RULES["warning_designation"][
                "requirements_ko"
            ]
            entry["within_days"] = rules_engine.RULES["warning_designation"][
                "within_days_after_alert"
            ]
        out.append(entry)
    return {
        "stages": out,
        "stats": STATS.get("warning_after_10td"),
        "release_ko": rules_engine.RULES["warning_designation"]["release_ko"],
        "sources": rules_engine.RESTRICTIONS["sources"],
        "disclaimer": DISCLAIMER,
    }


@app.get("/api/board")
def board(as_of: str = "latest"):
    key = resolve_as_of(as_of)
    if key not in BOARD:
        raise HTTPException(404, f"{key} 보드 데이터가 없습니다")
    return BOARD[key]


@app.get("/api/diagnose/{issue_code}")
def diagnose(issue_code: str, as_of: str = "latest"):
    key = resolve_as_of(as_of)
    row = get_row(issue_code, key)
    closes = get_closes(issue_code, key)
    prox = rules_engine.rule_proximity(closes, float(row["caution_cnt_15d"]))

    cards = []
    top = SHAP[(SHAP["as_of"] == key) & (SHAP["issue_code"] == issue_code)].nsmallest(
        5, "rank"
    )
    for r in top.itertuples():
        cards.append(
            {
                "feature": r.feature,
                "name_ko": shap_text.FEATURE_NAMES_KO.get(r.feature, r.feature),
                "value": None if pd.isna(r.value) else round(float(r.value), 3),
                "delta_pp": float(r.delta_pp),
                "sentence": shap_text.sentence(
                    r.feature,
                    None if pd.isna(r.value) else float(r.value),
                    float(r.delta_pp),
                ),
            }
        )

    history = WINDOWS[
        (WINDOWS["as_of"] == key) & (WINDOWS["issue_code"] == issue_code)
    ].tail(60)
    hist_closes = rescale_to_actual(
        [float(r.adj_close) for r in history.itertuples()], row["close"]
    )
    return {
        "issue_code": issue_code,
        "issue_name": row["issue_name"],
        "market": row["market"],
        "as_of": key,
        "close": None if pd.isna(row["close"]) else float(row["close"]),
        "change_pct": (
            None if pd.isna(row["ret_1d"]) else round(float(row["ret_1d"]), 2)
        ),
        "stage": row["stage"],
        "stage_ko": STAGE_KO.get(row["stage"], row["stage"]),
        "signal": row["signal"],
        "proximity": prox,
        "transition": {
            "prob": round(float(row["prob"]), 4),
            "grade": row["grade"],
            "horizon_days": 10,
            "grade_meaning": GRADE_MEANING,
            "grade_detail": GRADE_DETAIL,
        },
        "shap_cards": cards[:3],
        "alert_context": {
            "alert_active": bool(row["alert_active"]),
            "days_since_alert": float(row["days_since_alert"]),
            "caution_cnt_15d": float(row["caution_cnt_15d"]),
            "in_warning": bool(row["in_warning"]),
        },
        "price_history": [
            {
                "date": r.date,
                # 차트는 수정주가 — 단 as_of 당일 종가에 재정박해 히어로 표시가와 맞춘다
                "close": hist_close,
                "change_pct": None if pd.isna(r.ret_1d) else round(float(r.ret_1d), 2),
            }
            for r, hist_close in zip(history.itertuples(), hist_closes)
        ],
        "basis_badge": BASIS_BADGE,
        "disclaimer": DISCLAIMER,
    }


class WhatifRequest(BaseModel):
    issue_code: str
    as_of: str = "latest"
    scenario: list[float] = Field(min_length=1, max_length=5)


@app.post("/api/whatif")
def whatif(req: WhatifRequest):
    key = resolve_as_of(req.as_of)
    row = get_row(req.issue_code, key)
    closes = get_closes(req.issue_code, key)
    result = rules_engine.whatif(
        closes,
        req.scenario,
        caution_cnt_15d=float(row["caution_cnt_15d"]),
        stage=row["stage"],
        days_since_alert=float(row["days_since_alert"]),
    )

    # 트랙 B 근사 재추론: 가격 파생 피처만 시뮬 값으로 교체, 거래량 계열은 유지(가정 명시)
    x = row[FEATURES].astype(float).copy()
    n = len(req.scenario)
    sim_closes = list(closes)
    for p in req.scenario:
        sim_closes.append(sim_closes[-1] * (1 + p / 100))
    for w, col in [
        (1, "ret_1d"),
        (3, "ret_3d"),
        (5, "ret_5d"),
        (15, "ret_15d"),
        (60, "ret_60d"),
    ]:
        if len(sim_closes) > w:
            x[col] = (sim_closes[-1] / sim_closes[-1 - w] - 1) * 100
    thr = rules_engine.RULES["warning_alert_rules"]
    thr_map = {r["id"]: r["close_return_threshold_pct"] for r in thr}
    x["prox_ultra_short"] = x["ret_3d"] / thr_map["ultra_short_surge"]
    x["prox_short"] = x["ret_5d"] / thr_map["short_surge"]
    x["prox_mid_long"] = x["ret_15d"] / thr_map["mid_long_surge"]
    x["prox_repeat"] = x["ret_15d"] / thr_map["repeated_caution"]
    x["prox_max"] = max(x["prox_ultra_short"], x["prox_short"], x["prox_mid_long"])
    x["is_15d_high"] = 1 if sim_closes[-1] >= max(sim_closes[-15:]) else 0
    x["days_since_alert"] = min(x["days_since_alert"] + n, 999)
    margin = BOOSTER.predict(
        xgb.DMatrix(x.to_frame().T[FEATURES], feature_names=FEATURES),
        output_margin=True,
    )
    prob_after = float(ISO.predict(1 / (1 + np.exp(-margin)))[0])

    result["prob_after"] = round(prob_after, 4)
    result["prob_delta"] = round(prob_after - float(row["prob"]), 4)
    result["basis_badge"] = BASIS_BADGE
    result["disclaimer"] = DISCLAIMER
    return result


@app.get("/api/guide/{stage}")
def guide(stage: str):
    stages = rules_engine.RESTRICTIONS["stages"]
    if stage not in stages:
        raise HTTPException(404, f"알 수 없는 단계: {stage}")
    return {
        "stage": stage,
        **stages[stage],
        "sources": rules_engine.RESTRICTIONS["sources"],
        "disclaimer": DISCLAIMER,
    }


class ChatRequest(BaseModel):
    issue_code: str
    as_of: str = "latest"
    question: str
    history: list[dict] = []


def _stage_restrictions_text(stage: str) -> list[str]:
    info = rules_engine.RESTRICTIONS["stages"].get(
        stage, rules_engine.RESTRICTIONS["stages"]["caution"]
    )
    lines = [f"현재 단계는 '{info['name_ko']}'입니다."]
    if info.get("restrictions"):
        lines += [
            f"- {r['name_ko']}: {r['description_ko']}" for r in info["restrictions"]
        ]
    else:
        lines.append(info.get("note_ko", "현재 단계에서는 거래 제약이 없습니다."))
    if info.get("halt_trigger"):
        lines.append(f"주의: {info['halt_trigger']['description_ko']}")
    return lines


def fallback_answer(stage: str, question: str = "") -> str:
    """규칙 기반 Q&A — 질문 키워드에 해당하는 규칙 원문을 골라 답한다 (LLM 미사용, 비용 0).

    수치·제약은 전부 rules_krx.json / krx_restrictions.json 원문 인용이다.
    """
    q = question or ""
    info = rules_engine.RESTRICTIONS["stages"].get(
        stage, rules_engine.RESTRICTIONS["stages"]["caution"]
    )
    lines: list[str] = []

    if any(k in q for k in ("신용", "미수", "증거금", "대용")):
        lines.append(f"'{info['name_ko']}' 단계의 매수 관련 제약입니다.")
        rels = [
            r
            for r in info.get("restrictions", [])
            if r["id"] in ("margin_100", "no_credit_purchase", "no_collateral")
        ]
        if rels:
            lines += [f"- {r['name_ko']}: {r['description_ko']}" for r in rels]
        else:
            lines.append(
                "현재 단계에서는 신용·증거금 관련 제약이 없습니다. 다만 투자경고로 지정되면 "
                "위탁증거금 100% 납부, 신용융자 매수 금지, 대용증권 불인정이 적용됩니다."
            )
    elif any(k in q for k in ("해제", "언제 풀", "풀려", "언제까지")):
        wd = rules_engine.RULES["warning_designation"]
        lines.append(f"해제 기준: {wd['release_ko']}.")
        lines.append(
            f"해제 후에도 {rules_engine.RULES['redesignation_limit_business_days']}영업일 내 "
            "재지정 제한 규정이 적용됩니다(2025-12 개정)."
        )
    elif any(k in q for k in ("정지", "거래 못", "매매 못")):
        halt = rules_engine.RESTRICTIONS["stages"]["warning"]["halt_trigger"]
        lines.append(f"매매거래정지 조건: {halt['description_ko']}")
        lines.append("투자위험종목은 지정과 동시에 1일간 매매거래가 정지됩니다.")
    elif any(k in q for k in ("요건", "기준", "왜 지정", "어떻게 지정")):
        lines.append("투자경고 지정예고의 가격 기반 요건(종가 기준)입니다.")
        lines += [
            f"- {r['name_ko']}: {r['description_ko']}"
            for r in rules_engine.RULES["warning_alert_rules"]
        ]
        lines.append(
            "지정예고 후 10영업일 내 요건 재충족 + 15일 중 최고가 + 지수 대비 배수 조건을 "
            "충족하면 투자경고로 지정됩니다."
        )
    else:
        lines += _stage_restrictions_text(stage)

    lines.append(DISCLAIMER)
    return "\n".join(lines)


@app.post("/api/chat")
def chat(req: ChatRequest):
    key = resolve_as_of(req.as_of)
    row = get_row(req.issue_code, key)
    # 기본 동작은 규칙 기반 Q&A(비용 0 원칙). LLM은 키를 설정한 경우에만 켜지는 옵션.
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return {
            "answer": fallback_answer(row["stage"], req.question),
            "grounded": False,
        }

    import anthropic

    context = {
        "diagnosis": {
            "issue_name": row["issue_name"],
            "as_of": key,
            "stage": row["stage"],
            "stage_ko": STAGE_KO.get(row["stage"]),
            "transition_prob": round(float(row["prob"]), 4),
            "grade": row["grade"],
        },
        "restrictions": rules_engine.RESTRICTIONS,
        "rules": rules_engine.RULES,
    }
    system = (
        "너는 '테마주 과열 신호등' 서비스의 안내 도우미다. 한국거래소 시장경보 제도의 지정 요건과 "
        "거래 제약을 쉽게 설명한다. 반드시 지킬 것: (1) 수치·요건·제약은 아래 JSON에 있는 값만 그대로 인용하고, "
        "JSON에 없는 수치는 '제공된 데이터에 없다'고 답한다. (2) 주가 전망·매수/매도 권유를 하지 않는다. "
        "(3) 답변은 한국어로 간결하게, 마지막에 투자 권유가 아니라는 점을 한 줄로 덧붙인다.\n\n"
        f"<데이터>\n{json.dumps(context, ensure_ascii=False)}\n</데이터>"
    )
    client = anthropic.Anthropic()
    try:
        resp = client.messages.create(
            model="claude-opus-5",
            max_tokens=2048,
            system=system,
            messages=[*req.history[-6:], {"role": "user", "content": req.question}],
        )
    except anthropic.APIError:
        return {"answer": fallback_answer(row["stage"]), "grounded": False}
    if resp.stop_reason == "refusal":
        return {"answer": fallback_answer(row["stage"]), "grounded": False}
    text = "".join(b.text for b in resp.content if b.type == "text")
    return {"answer": text or fallback_answer(row["stage"]), "grounded": True}

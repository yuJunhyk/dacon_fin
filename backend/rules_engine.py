"""트랙 A 규칙 엔진 — data/rules_krx.json의 시장경보 지정 요건을 결정론적으로 재현.

pandas 비의존 순수 함수 모듈. 입력은 종가 리스트(시장 캘린더 기준, 거래정지일 ffill)와
경보 상태 플래그이며, 출력은 유형별 근접도·역산·What-if 판정이다.
모든 요건 수치는 rules_krx.json에서만 읽는다 (하드코딩 금지 — dev-principles).
"""

import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
RULES = json.loads((BASE_DIR / "data" / "rules_krx.json").read_text(encoding="utf-8"))
RESTRICTIONS = json.loads(
    (BASE_DIR / "data" / "krx_restrictions.json").read_text(encoding="utf-8")
)

PRICE_LIMIT_PCT = 30.0  # 국내 주식 가격제한폭(상·하한가)


def _ret_pct(closes: list[float], window: int) -> float | None:
    """window 영업일 수익률(%). 데이터 부족 시 None."""
    if len(closes) < window + 1 or closes[-1 - window] <= 0:
        return None
    return (closes[-1] / closes[-1 - window] - 1) * 100


def rule_proximity(closes: list[float], caution_cnt_15d: float = 0.0) -> list[dict]:
    """지정예고 요건 4유형의 근접도와 '내일 필요 등락률' 역산."""
    out = []
    for rule in RULES["warning_alert_rules"]:
        w = rule["window_days"]
        thr = rule["close_return_threshold_pct"]
        ret = _ret_pct(closes, w)
        item = {
            "rule_id": rule["id"],
            "name_ko": rule["name_ko"],
            "window_days": w,
            "threshold_pct": thr,
            "current_ret_pct": None if ret is None else round(ret, 2),
            "ratio": None if ret is None else round(max(ret, 0.0) / thr, 4),
            "required_next_day_pct": None,
            "feasible_in_one_day": None,
        }
        # 내일(t+1) 기준 w일 전 종가 = closes[-w] → 필요 종가 역산
        if len(closes) >= w + 1 and closes[-1] > 0:
            ref = closes[-w]
            required = (ref * (1 + thr / 100) / closes[-1] - 1) * 100
            item["required_next_day_pct"] = round(required, 2)
            item["feasible_in_one_day"] = required <= PRICE_LIMIT_PCT
        if rule["id"] == "repeated_caution":
            need = rule["caution_designations_min"]
            item["caution_cnt_15d"] = caution_cnt_15d
            item["caution_needed"] = need
            # 반복지정 유형은 (주의 횟수, 수익률) 둘 다 필요 → 근접도는 둘 중 병목
            if item["ratio"] is not None:
                item["ratio"] = round(min(item["ratio"], caution_cnt_15d / need), 4)
        out.append(item)
    return out


def prox_max(proximity: list[dict]) -> float:
    vals = [
        p["ratio"]
        for p in proximity
        if p["ratio"] is not None and p["rule_id"] != "repeated_caution"
    ]
    return max(vals, default=0.0)


def resolve_stage(
    in_warning: bool, in_risk: bool, alert_active: bool, caution_cnt_15d: float
) -> str:
    if in_risk:
        return "risk"
    if in_warning:
        return "warning"
    if alert_active:
        return "warning_alert"
    if caution_cnt_15d >= 1:
        return "caution"
    return "normal"


def resolve_signal(stage: str, proximity_max: float) -> str:
    if stage in ("warning", "risk"):
        return "red"
    if stage == "warning_alert" or proximity_max >= 0.5:
        return "yellow"
    return "blue"


def _is_15d_high(closes: list[float]) -> bool:
    window = closes[-15:] if len(closes) >= 15 else closes
    return closes[-1] >= max(window)


def whatif(
    closes: list[float],
    scenario_pcts: list[float],
    caution_cnt_15d: float = 0.0,
    stage: str = "normal",
    days_since_alert: float = 999,
) -> dict:
    """가상 등락률 경로를 적용하며 예고/지정/위험/거래정지 트리거를 일자별 판정.

    가정(assumptions로 반환): 지수 보합(배수 요건 자동 충족 취급), 15일 신고가 요건은 시뮬 종가로 판정,
    투자주의 반복지정 횟수는 현재값 유지.
    """
    within = RULES["warning_designation"]["within_days_after_alert"]
    risk_rules = RULES["risk_designation_rules"]
    halt_thr = RESTRICTIONS["stages"]["warning"]["halt_trigger"]
    sim = list(closes)
    cur_stage = stage
    alert_age = days_since_alert if stage == "warning_alert" else None
    days_out = []
    for i, pct in enumerate(scenario_pcts, start=1):
        sim.append(sim[-1] * (1 + pct / 100))
        prox = rule_proximity(sim, caution_cnt_15d)
        hits = [
            p["rule_id"] for p in prox if p["ratio"] is not None and p["ratio"] >= 1.0
        ]
        alert_triggered = bool(hits) and cur_stage in ("normal", "caution")
        designation_triggered = False
        risk_triggered = False
        halt_triggered = False

        if alert_triggered:
            cur_stage = "warning_alert"
            alert_age = 0
        elif cur_stage == "warning_alert" and alert_age is not None:
            alert_age += 1

        if (
            cur_stage == "warning_alert"
            and alert_age is not None
            and alert_age <= within
        ):
            if bool(hits) and _is_15d_high(sim):
                designation_triggered = True
                cur_stage = "warning"
        elif cur_stage == "warning":
            risk_hits = [
                r["id"]
                for r in risk_rules
                if (ret := _ret_pct(sim, r["window_days"])) is not None
                and ret >= r["close_return_threshold_pct"]
            ]
            if risk_hits and _is_15d_high(sim):
                risk_triggered = True
                cur_stage = "risk"
            ret2 = _ret_pct(sim, halt_thr["cumulative_days"])
            if ret2 is not None and ret2 >= halt_thr["return_threshold_pct"]:
                halt_triggered = True  # 경고 지정 중 2일 누적 상승 → 1일 매매거래정지

        days_out.append(
            {
                "day": i,
                "close": round(sim[-1], 1),
                "hits": hits,
                "alert_triggered": alert_triggered,
                "designation_triggered": designation_triggered,
                "risk_triggered": risk_triggered,
                "halt_triggered": halt_triggered,
            }
        )

    final_prox = rule_proximity(sim, caution_cnt_15d)
    return {
        "days": days_out,
        "stage_after": cur_stage,
        "signal_after": resolve_signal(cur_stage, prox_max(final_prox)),
        "proximity_after": final_prox,
        "assumptions": [
            "지수 보합 가정(지수 대비 배수 요건은 상승 시 충족으로 간주)",
            "투자주의 반복지정 횟수는 현재값 유지 가정",
            "거래량·회전율은 마지막 값 유지 가정(전이확률 근사 재추론 시)",
        ],
    }

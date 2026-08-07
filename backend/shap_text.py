"""SHAP 기여도 → 소비자 문장 번역 템플릿 (F2 설명 카드).

결정적 템플릿만 사용한다 — 문장 구조·수치는 전부 서버 계산값이며 LLM을 거치지 않는다.
delta_pp: 해당 피처가 보정 확률을 몇 %p 움직였는지 (양수 = 위험 증가).
"""

FEATURE_NAMES_KO = {
    "prox_max": "지정 요건 근접도",
    "prox_ultra_short": "초단기급등 요건 근접도",
    "prox_short": "단기급등 요건 근접도",
    "prox_mid_long": "중장기급등 요건 근접도",
    "prox_repeat": "주의 반복지정 요건 근접도",
    "ret_1d": "당일 수익률",
    "ret_3d": "3일 수익률",
    "ret_5d": "5일 수익률",
    "ret_15d": "15일 수익률",
    "ret_60d": "60일 수익률",
    "vol_20d": "최근 변동성",
    "turnover": "회전율",
    "turnover_z60": "회전율(평소 대비)",
    "value_z60": "거래대금(평소 대비)",
    "excess_5d": "지수 대비 5일 초과수익률",
    "excess_15d": "지수 대비 15일 초과수익률",
    "index_ret_5d": "시장 지수 5일 수익률",
    "limit_up_cnt_15d": "최근 15일 상한가 횟수",
    "consec_up_days": "연속 상승일수",
    "is_15d_high": "15일 신고가 여부",
    "mcap_pctile": "시가총액 순위",
    "log_mcap": "시가총액 규모",
    "is_kosdaq": "코스닥 소속 여부",
    "caution_cnt_15d": "최근 15일 투자주의 횟수",
    "caution_cnt_90d": "최근 90일 투자주의 횟수",
    "warning_cnt_252d": "최근 1년 투자경고 이력",
    "days_since_alert": "지정예고 후 경과일",
    "alert_active": "지정예고 상태",
}


def _direction(delta_pp: float) -> str:
    return "올렸어요" if delta_pp >= 0 else "내렸어요"


def sentence(feature: str, value: float | None, delta_pp: float) -> str:
    d = abs(delta_pp)
    name = FEATURE_NAMES_KO.get(feature, feature)
    v = 0.0 if value is None else value

    if feature.startswith("prox"):
        return f"{name}가 요건의 {v:.0%} 수준까지 도달한 점이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature.startswith("ret_") or feature.startswith("excess"):
        return f"{name} {v:+.1f}%가 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature in ("turnover_z60", "value_z60"):
        level = "높은" if v > 0 else "낮은"
        return f"거래가 평소보다 {abs(v):.1f} 표준편차 {level} 점이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature == "days_since_alert":
        if v >= 900:
            return f"최근 지정예고 이력이 없다는 점이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
        return f"지정예고 후 {v:.0f}영업일째라는 점이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature == "alert_active":
        state = "지정예고 상태라는 점" if v >= 1 else "지정예고 상태가 아니라는 점"
        return f"{state}이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature == "is_15d_high":
        state = "15일 신고가라는 점" if v >= 1 else "15일 신고가가 아니라는 점"
        return f"{state}이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature in (
        "caution_cnt_15d",
        "caution_cnt_90d",
        "warning_cnt_252d",
        "limit_up_cnt_15d",
        "consec_up_days",
    ):
        return f"{name} {v:.0f}회가 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature == "mcap_pctile":
        return f"시가총액이 전체 상위 {100 - v * 100:.0f}% 수준이라는 점이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    if feature == "is_kosdaq":
        market = "코스닥 종목이라는 점" if v >= 1 else "유가증권 종목이라는 점"
        return f"{market}이 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"
    return f"{name}이(가) 지정 확률을 {d:.1f}%p {_direction(delta_pp)}"

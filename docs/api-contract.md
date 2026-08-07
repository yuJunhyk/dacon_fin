# API 계약 (M0) — 백엔드 ↔ 프론트

Base URL: `http://localhost:8000/api`. 모든 응답은 JSON, 날짜는 `YYYYMMDD` 문자열, 수익률·확률은 숫자(%·0~1).
모든 진단 응답에는 `basis_badge: "전일 종가 기준"`과 `disclaimer`(면책 문구)가 포함된다 — 프론트는 전 화면에 상시 노출한다.

## GET /api/presets
데모 프리셋 3종. `[{id, label, issue_code, issue_name, as_of, description, epilogue}]`
- `epilogue`: 프리셋 시점 이후 실제로 벌어진 일(예: "6영업일 뒤 실제 투자경고 지정") — 데모 멘트용.

## GET /api/board?as_of=latest
홈 경보 보드. `{as_of, new_warnings: [{issue_code, issue_name, market, designated_date}], new_alerts: [...], top_proximity: [{issue_code, issue_name, market, close, change_pct, prox_max, signal, prob_grade}] (상위 20)}`

## GET /api/diagnose/{issue_code}?as_of=latest|YYYYMMDD
진단 대시보드 데이터.
```
{
  issue_code, issue_name, market, as_of, close, change_pct,
  stage: "normal"|"caution"|"warning_alert"|"warning"|"risk",
  signal: "blue"|"yellow"|"red",
  proximity: [{rule_id, name_ko, window_days, threshold_pct,
               current_ret_pct, ratio,            // ratio = 현재수익률/임계값 (음수면 0으로 클립해 표시)
               required_next_day_pct,             // 내일 요건 충족에 필요한 등락률(역산)
               feasible_in_one_day}],             // ±30% 가격제한폭 내 가능 여부
  transition: {prob, grade: "low"|"elevated"|"high", horizon_days: 10,
               grade_meaning},                    // 예: "테스트 기간 정밀도 64.6%"
  shap_cards: [{feature, name_ko, value, delta_pp, sentence}],  // 상위 3~5
  alert_context: {alert_active, days_since_alert, caution_cnt_15d, in_warning},
  price_history: [{date, close, change_pct}],     // 최근 60영업일
  basis_badge, disclaimer
}
```
- `stage` 판정: 공표 사실(KIND) 기반. `proximity`는 규칙 엔진(트랙 A), `transition`은 XGBoost(트랙 B).
- SHAP `sentence`는 백엔드 템플릿이 생성한 소비자 문장. 수치는 전부 서버 계산값.

## POST /api/whatif
`{issue_code, as_of, scenario: [pct, pct, ...]}`  // 1~5일 가상 등락률 경로
→
```
{
  days: [{day, close, hits: [rule_id],            // 그날 새로 충족된 지정예고 요건
          alert_triggered, designation_triggered, // 예고 신규/예고→지정 전이 (지수 보합 가정)
          risk_triggered, halt_triggered}],       // 경고→위험, 2일 40% 거래정지
  stage_after, signal_after,
  prob_after, prob_delta,                         // 트랙 B 근사 재추론 (거래량 유지 가정)
  assumptions: [...]                              // "지수 보합 가정" 등 명시
}
```

## GET /api/guide/{stage}
`krx_restrictions.json`의 해당 단계 원문 그대로. `{stage, name_ko, restrictions: [...], halt_trigger?, sources, disclaimer}`

## POST /api/chat
`{issue_code, as_of, question, history: [{role, content}]}`
→ `{answer, grounded: true|false}`
- 서버가 진단 결과·제약 JSON을 컨텍스트로 주입. `ANTHROPIC_API_KEY` 없으면 `grounded: false` + 규칙 기반 템플릿 답변(우아한 폴백).
- LLM은 JSON에 없는 수치를 답하지 않도록 시스템 프롬프트로 강제.

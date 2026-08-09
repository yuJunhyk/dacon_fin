// 사용자 대면 한글 라벨·색상 매핑 + 숫자/날짜 포맷터
import type { ProbGrade, Signal, Stage } from "./api";

export const STAGE_LABELS: Record<Stage, string> = {
  normal: "정상",
  caution: "투자주의 이력",
  warning_alert: "투자경고 지정예고",
  warning: "투자경고",
  risk: "투자위험",
};

export const GRADE_LABELS: Record<ProbGrade, string> = {
  low: "낮음",
  elevated: "유의",
  high: "높음",
};

/** 면(fill)용 원색 — 램프·게이지 채움·점·차트 선. globals.css의 --color-signal-* 와 같은 값. */
export const SIGNAL_COLORS: Record<Signal, string> = {
  blue: "#3182f6",
  yellow: "#fe9800", // 노랑(#facc15)은 흰 배경 대비 1.53:1이라 앰버로 옮겼다
  red: "#f04452",
};

/** 텍스트용 진한 단계 — 흰 배경에서 AA(4.5:1)를 넘겨야 하는 글자에 쓴다. */
export const SIGNAL_TEXT_COLORS: Record<Signal, string> = {
  blue: "#1b64da",
  yellow: "#b86200",
  red: "#d22030",
};

/** 틴트 배경 — 원색 16%를 흰 배경에 합성한 고정색. 알파 중첩을 대신한다. */
export const SIGNAL_TINTS: Record<Signal, string> = {
  blue: "#deebfe",
  yellow: "#fff3e0",
  red: "#fde1df",
};

export const SIGNAL_LABELS: Record<Signal, string> = {
  blue: "안정",
  yellow: "과열 주의",
  red: "경보 지정",
};

export const GRADE_TO_SIGNAL: Record<ProbGrade, Signal> = {
  low: "blue",
  elevated: "yellow",
  high: "red",
};

/** "20260807" → "2026.08.07" (형식이 다르면 원문 그대로) */
export function fmtDate(yyyymmdd: string): string {
  if (!/^\d{8}$/.test(yyyymmdd)) return yyyymmdd;
  return `${yyyymmdd.slice(0, 4)}.${yyyymmdd.slice(4, 6)}.${yyyymmdd.slice(6, 8)}`;
}

/** 12345.6 → "12,346" (원화 표시용 반올림) */
export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString("ko-KR");
}

/** 5.23 → "+5.2%" / -3 → "-3.0%" */
export function fmtPct(pct: number, digits = 1): string {
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}

/** 0.646 → "64.6%" (확률 0~1) */
export function fmtProb(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

/** 확률 변화량 0.12 → "+12.0%p" */
export function fmtProbDelta(d: number): string {
  const sign = d > 0 ? "+" : "";
  return `${sign}${(d * 100).toFixed(1)}%p`;
}

/** SHAP delta(%p 단위) 8.2 → "+8.2%p" */
export function fmtPp(pp: number): string {
  const sign = pp > 0 ? "+" : "";
  return `${sign}${pp.toFixed(1)}%p`;
}

/** 등락률 색상 클래스 (국내 관례: 상승 빨강 / 하락 파랑) */
export function changeColorClass(pct: number): string {
  if (pct > 0) return "text-up";
  if (pct < 0) return "text-down";
  return "text-ink-2";
}

/** 지정 요건 rule_id → 한글 유형명 (백엔드 rules_krx.json의 name_ko와 동일) */
export const RULE_LABELS: Record<string, string> = {
  ultra_short_surge: "초단기급등",
  short_surge: "단기급등",
  mid_long_surge: "중장기급등",
  repeated_caution: "투자주의 반복지정",
  risk_ultra_short: "초단기급등(위험)",
  risk_short: "단기급등(위험)",
  risk_mid_long: "중장기급등(위험)",
};

export function ruleLabel(id: string): string {
  return RULE_LABELS[id] ?? id;
}

/** 단계별 초보자용 한 줄 설명 — 제도 용어를 몰라도 이해되는 소비자 언어.
 *  수치·제약 원문은 API(/api/stages, /api/guide)에서 오고, 여기는 정성적 풀이만 담는다. */
export const STAGE_EXPLAIN: Record<string, string> = {
  normal: "경보 이력이 없는 보통 상태예요. 거래에 아무 제약이 없어요.",
  caution:
    "거래소가 \"이 종목, 좀 이상한 움직임이 있어요\"라고 하루짜리 공지를 낸 적이 있는 상태예요. 아직 제약은 없어요.",
  warning_alert:
    "거래소가 \"여기서 더 급등하면 투자경고로 지정하겠다\"고 공식 예고한 상태예요. 마지막 경고장인 셈이에요.",
  warning:
    "과열이 공식 확인된 상태예요. 현금 100%로만 살 수 있고, 신용(빚내서 투자)으로는 살 수 없어요.",
  risk: "가장 높은 경보 단계예요. 지정되는 순간 하루 동안 아예 거래가 정지돼요.",
};

/** 어려운 용어 툴팁 설명 */
export const TERM_TIPS: Record<string, string> = {
  proximity:
    "거래소가 공표한 지정 요건(예: 5일간 60% 상승)에 현재 얼마나 가까운지를 %로 나타낸 값이에요. 100%면 요건을 이미 충족했다는 뜻이에요.",
  transition:
    "과거 5년간의 실제 지정 사례를 학습한 모델이 계산한, 앞으로 10영업일 안에 이 종목이 투자경고로 지정될 확률이에요. 주가 전망이 아니라 거래소 조치의 가능성이에요.",
  basis:
    "시세 데이터가 하루 늦게 공개되기 때문에 모든 진단은 전일 종가 기준이에요. 시장경보 제도 자체도 종가 기준으로 판정돼요.",
};

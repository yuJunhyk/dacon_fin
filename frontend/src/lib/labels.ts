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

export const SIGNAL_COLORS: Record<Signal, string> = {
  blue: "#3b82f6",
  yellow: "#facc15",
  red: "#ef4444",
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

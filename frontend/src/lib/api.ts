// API 계약(docs/api-contract.md) 타입 + fetch 헬퍼.
// Base: /api → next.config.ts rewrite가 http://localhost:8000/api 로 프록시.

export type Signal = "blue" | "yellow" | "red";
export type Stage = "normal" | "caution" | "warning_alert" | "warning" | "risk";
export type ProbGrade = "low" | "elevated" | "high";

// GET /api/presets
export interface Preset {
  id: string;
  label: string;
  issue_code: string;
  issue_name?: string; // 실측: 백엔드 응답에 없을 수 있음
  as_of: string;
  description: string;
  epilogue: string;
}

// GET /api/board
export interface BoardEvent {
  issue_code: string;
  issue_name: string;
  market?: string; // 실측: 백엔드 응답에 없을 수 있음
  designated_date: string;
}

export interface BoardTopItem {
  issue_code: string;
  issue_name: string;
  market: string;
  close: number;
  change_pct: number;
  prox_max: number;
  signal: Signal;
  prob_grade: ProbGrade;
}

export interface Board {
  as_of: string;
  new_warnings: BoardEvent[];
  new_alerts: BoardEvent[];
  top_proximity: BoardTopItem[];
}

// GET /api/diagnose/{issue_code}
export interface ProximityItem {
  rule_id: string;
  name_ko: string;
  window_days: number;
  threshold_pct: number;
  current_ret_pct: number;
  ratio: number; // 현재수익률/임계값 (음수는 0으로 클립해 표시)
  required_next_day_pct: number; // 내일 요건 충족에 필요한 등락률(역산)
  feasible_in_one_day: boolean; // ±30% 가격제한폭 내 가능 여부
}

export interface Transition {
  prob: number; // 0~1
  grade: ProbGrade;
  horizon_days: number;
  /** 화면에 보이는 한 줄 요약 */
  grade_meaning: string;
  /** 툴팁으로 접어 두는 근거 수치(정밀도·기저율) */
  grade_detail: string;
}

export interface ShapCardData {
  feature: string;
  name_ko: string;
  value: number | string;
  delta_pp: number;
  sentence: string;
}

export interface AlertContext {
  alert_active: boolean;
  days_since_alert: number | null;
  caution_cnt_15d: number;
  in_warning: boolean;
}

export interface PricePoint {
  date: string;
  close: number;
  change_pct: number;
}

export interface Diagnose {
  issue_code: string;
  issue_name: string;
  market: string;
  as_of: string;
  close: number;
  change_pct: number;
  stage: Stage;
  signal: Signal;
  proximity: ProximityItem[];
  transition: Transition;
  shap_cards: ShapCardData[];
  alert_context: AlertContext;
  price_history: PricePoint[];
  basis_badge: string;
  disclaimer: string;
}

// POST /api/whatif
export interface WhatIfRequest {
  issue_code: string;
  as_of: string;
  scenario: number[]; // 1~5일 가상 등락률(%) 경로
}

export interface WhatIfDay {
  day: number;
  close: number;
  hits: string[]; // 그날 새로 충족된 지정예고 요건 rule_id
  alert_triggered: boolean;
  designation_triggered: boolean;
  risk_triggered: boolean;
  halt_triggered: boolean;
}

export interface WhatIfResult {
  days: WhatIfDay[];
  stage_after: Stage;
  signal_after: Signal;
  prob_after: number;
  prob_delta: number;
  assumptions: string[];
}

// GET /api/guide/{stage}
export interface GuideRestriction {
  name_ko: string;
  description_ko: string;
}

// halt_trigger·sources는 계약에 상세 스키마가 없어 방어적으로 타입 지정
// (실측: halt_trigger는 {name_ko, description_ko, ...} 객체, sources는 {키: URL} 맵)
export type GuideHaltTrigger =
  | string
  | { name_ko?: string; description_ko?: string; condition_ko?: string };

export type GuideSource = string | { name?: string; label?: string; url?: string };

export interface Guide {
  stage: Stage;
  name_ko: string;
  restrictions: GuideRestriction[];
  halt_trigger?: GuideHaltTrigger | null;
  sources: GuideSource[] | Record<string, string>;
  disclaimer: string;
}

// GET /api/search
export interface SearchResult {
  issue_code: string;
  issue_name: string;
  market: string;
  close: number | null;
  change_pct: number | null;
  signal: Signal;
  stage: Stage;
  grade: ProbGrade;
}

export interface SearchResponse {
  as_of: string;
  results: SearchResult[];
}

// GET /api/stages — 시장경보 5단계 사다리 (제약·요건 원문 + 과거 통계)
export interface StageInfo {
  stage: Stage;
  name_ko: string;
  restrictions: string[];
  restrictions_detail: GuideRestriction[];
  note_ko: string | null;
  halt_trigger?: GuideHaltTrigger | null;
  alert_rules?: { name_ko: string; description_ko: string }[];
  designation_ko?: string[];
  within_days?: number;
}

export interface WarningAfterStats {
  count: number;
  median_ret_pct: number;
  mean_ret_pct: number;
  negative_share: number;
  period: string;
  note_ko: string;
}

export interface StagesResponse {
  stages: StageInfo[];
  stats: WarningAfterStats | null;
  release_ko: string;
  sources: Record<string, string>;
  disclaimer: string;
}

// POST /api/chat
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  issue_code: string;
  as_of: string;
  question: string;
  history: ChatTurn[];
}

export interface ChatResponse {
  answer: string;
  grounded: boolean;
}

// GET /api/watchlist?codes=A,B,C — 관심종목 일괄 조회(서버는 목록을 저장하지 않는다)
export interface WatchItem {
  issue_code: string;
  issue_name: string;
  market: string;
  close: number | null;
  change_pct: number | null;
  signal: Signal;
  stage: Stage;
  prob_grade: ProbGrade;
  prob: number;
  prox_max: number | null;
}

export interface WatchlistResponse {
  as_of: string;
  items: WatchItem[];
  /** 캐시에 없어 조회되지 않은 코드 (상장폐지·비대상 종목) */
  missing: string[];
}

export const DEFAULT_DISCLAIMER =
  "본 서비스는 주가 하락을 예측하지 않습니다. 한국거래소 시장경보 제도상 지정 가능성과 그에 따른 거래 제약을 안내합니다. 투자 권유가 아니니 투자 판단의 참고 자료로 활용해 주세요.";

export const BACKEND_DOWN_MESSAGE =
  "백엔드(localhost:8000)에 연결할 수 없습니다. 백엔드 서버 실행 후 다시 시도해 주세요.";

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { cache: "no-store", ...init });
  } catch {
    throw new ApiError(BACKEND_DOWN_MESSAGE);
  }
  if (!res.ok) {
    // 백엔드 미기동 시 rewrite 프록시가 5xx를 돌려준다
    throw new ApiError(
      res.status >= 500 ? BACKEND_DOWN_MESSAGE : `요청 실패 (HTTP ${res.status})`,
    );
  }
  return (await res.json()) as T;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const api = {
  presets: () => request<Preset[]>("/presets"),
  board: (asOf = "latest") =>
    request<Board>(`/board?as_of=${encodeURIComponent(asOf)}`),
  diagnose: (issueCode: string, asOf = "latest") =>
    request<Diagnose>(
      `/diagnose/${encodeURIComponent(issueCode)}?as_of=${encodeURIComponent(asOf)}`,
    ),
  whatif: (body: WhatIfRequest) => post<WhatIfResult>("/whatif", body),
  guide: (stage: Stage) => request<Guide>(`/guide/${stage}`),
  chat: (body: ChatRequest) => post<ChatResponse>("/chat", body),
  search: (q: string) =>
    request<SearchResponse>(`/search?q=${encodeURIComponent(q)}`),
  stages: () => request<StagesResponse>("/stages"),
  watchlist: (codes: string[]) =>
    request<WatchlistResponse>(
      `/watchlist?codes=${encodeURIComponent(codes.join(","))}`,
    ),
};

"use client";

// 행동 가이드: 현재 단계의 거래 제약 카드(krx_restrictions 원문) + 거래정지
// 트리거 경고 + 근거 출처. 하단에 대화형 안내 챗(POST /api/chat).
// 진단만 하고 끝나지 않도록, 진단 결과가 곧장 제약·행동 안내로 이어진다.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type ChatTurn,
  type Diagnose,
  type Guide,
  type GuideHaltTrigger,
  type GuideSource,
} from "@/lib/api";
import { STAGE_LABELS } from "@/lib/labels";
import { ErrorCard, Skeleton } from "@/components/Feedback";
import { useStages } from "@/components/StageLadder";

/** 아직 경고·위험이 아닌 단계에서: "지금 할 수 있는 것 vs 투자경고로 지정되면" 전후 비교.
 *  제약 원문은 /api/stages(krx_restrictions.json)에서만 가져온다. */
function BeforeAfterCompare() {
  const data = useStages();
  if (!data) return null;
  const warning = data.stages.find((s) => s.stage === "warning");
  if (!warning) return null;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-line bg-card p-4">
        <p className="text-body font-bold text-ink">
          지금은 <span className="text-info-text">이렇게 거래할 수 있어요</span>
        </p>
        <ul className="mt-2.5 space-y-1.5 text-body leading-relaxed text-ink-2">
          <li>· 증거금 일부만으로 매수 주문 가능</li>
          <li>· 신용융자로도 매수 가능</li>
          <li>· 보유 주식을 담보(대용증권)로 활용 가능</li>
        </ul>
        <p className="mt-2.5 text-label text-ink-3">
          ※ 일반 종목 기준. 증권사별 정책에 따라 다를 수 있어요.
        </p>
      </div>
      <div className="rounded-xl border border-danger-text/25 bg-danger-tint p-4">
        <p className="text-body font-bold text-ink">
          투자경고로 지정되면 <span className="text-danger-text">이게 막혀요</span>
        </p>
        <ul className="mt-2.5 space-y-1.5 text-body leading-relaxed text-ink-2">
          {warning.restrictions_detail.map((r) => (
            <li key={r.name_ko}>
              · <span className="font-semibold text-ink">{r.name_ko}</span> —{" "}
              {r.description_ko}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** 과거 투자경고 지정 후 실제로 무슨 일이 있었는지 — 예측이 아닌 과거 통계 */
function HistoricalStat() {
  const data = useStages();
  if (!data?.stats) return null;
  const s = data.stats;
  return (
    <div className="rounded-xl border border-line bg-card-deep p-4">
      <p className="text-body font-bold text-ink">
        과거 투자경고 지정 종목들은 그 후 어떻게 됐을까요?
      </p>
      <p className="mt-1.5 text-body leading-relaxed text-ink-2">
        {s.period} 실제 지정 {s.count.toLocaleString()}건 기준, 지정 후
        10영업일 동안{" "}
        <strong className="text-ink">
          {Math.round(s.negative_share * 100)}%가 하락
        </strong>
        했고 수익률 중앙값은{" "}
        <strong className="text-ink">{s.median_ret_pct}%</strong>였습니다.
      </p>
      <p className="mt-1.5 text-label leading-relaxed text-ink-3">{s.note_ko}</p>
    </div>
  );
}

function haltTriggerTitle(halt: GuideHaltTrigger): string {
  if (typeof halt !== "string" && halt.name_ko) return halt.name_ko;
  return "매매거래정지 트리거";
}

function haltTriggerText(halt: GuideHaltTrigger): string {
  if (typeof halt === "string") return halt;
  return (
    halt.description_ko ??
    halt.condition_ko ??
    "지정 중 추가 급등 시 매매거래정지가 발동될 수 있습니다."
  );
}

// sources 키(실측: warning/risk/easylaw) → 한글 라벨
const SOURCE_KEY_LABELS: Record<string, string> = {
  warning: "KRX 시장경보(투자경고)",
  risk: "KRX 시장경보(투자위험)",
  easylaw: "생활법령정보",
};

/** 배열형·객체맵형 sources를 모두 {label, url}[] 로 정규화 */
function normalizeSources(
  sources: GuideSource[] | Record<string, string>,
): { label: string; url: string | null }[] {
  if (Array.isArray(sources)) {
    return sources.map((src) => {
      if (typeof src === "string") {
        return { label: src, url: src.startsWith("http") ? src : null };
      }
      return {
        label: src.name ?? src.label ?? src.url ?? "출처",
        url: src.url ?? null,
      };
    });
  }
  return Object.entries(sources).map(([key, url]) => ({
    label: SOURCE_KEY_LABELS[key] ?? key,
    url,
  }));
}

function GuideContent({ guide }: { guide: Guide }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h2 className="text-title-2 font-bold text-ink">
          「{guide.name_ko}」 단계에 적용되는 거래 제약
        </h2>
        <span className="text-label text-ink-3">
          KRX 규정 원문 기반 — {STAGE_LABELS[guide.stage]}
        </span>
      </div>

      {guide.restrictions.length === 0 ? (
        <div className="space-y-4">
          <p className="rounded-xl border border-line bg-card p-5 text-body text-ink-2">
            아직 이 단계에서는 거래 제약이 없어요. 하지만 투자경고로 지정되면
            아래처럼 달라집니다.
          </p>
          <BeforeAfterCompare />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {guide.restrictions.map((r, i) => (
            <div key={r.name_ko} className="rounded-xl border border-line bg-card p-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-danger-text/25 bg-danger-tint text-label font-bold tabular-nums text-ink">
                  {i + 1}
                </span>
                <p className="text-body font-bold text-ink">{r.name_ko}</p>
              </div>
              <p className="mt-2 text-body leading-relaxed text-ink-2">
                {r.description_ko}
              </p>
            </div>
          ))}
        </div>
      )}

      {guide.halt_trigger != null && (
        <div className="rounded-xl border border-danger-text/25 bg-danger-tint p-4">
          <p className="text-body font-bold text-ink">
            {haltTriggerTitle(guide.halt_trigger)}
          </p>
          <p className="mt-1.5 text-body leading-relaxed text-ink-2">
            {haltTriggerText(guide.halt_trigger)}
          </p>
        </div>
      )}

      <HistoricalStat />

      {normalizeSources(guide.sources).length > 0 && (
        <div className="text-label text-ink-3">
          <span className="font-semibold">근거: </span>
          {normalizeSources(guide.sources).map(({ label, url }, i) => (
            <span key={`${i}-${label}`}>
              {i > 0 && " · "}
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-line underline-offset-2 hover:text-ink-2"
                >
                  {label}
                </a>
              ) : (
                label
              )}
            </span>
          ))}
        </div>
      )}

      {/* 면책 문구는 전 화면 푸터(AppShell)에 이미 있다. 한 화면에서 두 번 읽히지 않게 뺀다. */}
    </div>
  );
}

interface ChatMessage extends ChatTurn {
  grounded?: boolean;
}

const SUGGESTED_QUESTIONS = [
  "신용으로 사면 어떻게 돼?",
  "지정되면 언제 풀려?",
  "매매거래정지는 언제 되나요?",
];

function ChatSection({ diagnose }: { diagnose: Diagnose }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, sending]);

  const send = useCallback(
    (question: string) => {
      const q = question.trim();
      if (!q || sending) return;
      const history: ChatTurn[] = messages.map(({ role, content }) => ({
        role,
        content,
      }));
      setError(null);
      setInput("");
      setSending(true);
      setMessages((prev) => [...prev, { role: "user", content: q }]);
      api
        .chat({
          issue_code: diagnose.issue_code,
          as_of: diagnose.as_of,
          question: q,
          history,
        })
        .then((res) => {
          setMessages((cur) => [
            ...cur,
            { role: "assistant", content: res.answer, grounded: res.grounded },
          ]);
        })
        .catch((e: unknown) => {
          setError(e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE);
        })
        .finally(() => setSending(false));
    },
    [diagnose.issue_code, diagnose.as_of, sending, messages],
  );

  return (
    <section className="rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-title-3 font-bold text-ink">제도가 궁금하면 물어보세요</h3>
        <span className="text-label text-ink-3">
          KRX 규정 원문을 근거로 답합니다 — 지어내지 않아요
        </span>
      </div>

      <div
        ref={scrollRef}
        className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1"
      >
        {messages.length === 0 && (
          <p className="py-4 text-center text-body text-ink-3">
            아래 추천 질문을 누르거나 직접 입력해 보세요.
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[75%] rounded-xl px-3.5 py-2.5 text-body leading-relaxed ${
                m.role === "user"
                  ? "bg-info-tint text-ink"
                  : "border border-line bg-card-deep text-ink"
              }`}
            >
              {/* 기본 경로는 항상 규칙 기반이다(백엔드가 grounded=false로 표시).
                  숨기지 않고 밝히는 편이 답변 근거를 분명히 한다. */}
              {m.role === "assistant" && m.grounded === false && (
                <span className="mb-1.5 inline-block rounded-full border border-line bg-card-raise px-2 py-0.5 text-badge font-semibold text-ink-3">
                  KRX 규정 원문 기반
                </span>
              )}
              <p className="whitespace-pre-wrap">{m.content}</p>
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-xl border border-line bg-card-deep px-3.5 py-2.5 text-body text-ink-3">
              답변 작성 중…
            </div>
          </div>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-lg border border-danger-text/25 bg-danger-tint px-3 py-2 text-label text-ink-2">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => send(q)}
            disabled={sending}
            className="rounded-full border border-line bg-card-deep px-3 py-1.5 text-label font-medium text-ink-2 transition-colors hover:border-info-text/30 hover:text-ink disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="예: 투자경고로 지정되면 내 주문에 어떤 제약이 생기나요?"
          className="min-h-11 flex-1 rounded-xl border border-line bg-card-deep px-3.5 py-2.5 text-body text-ink placeholder:text-ink-3 focus:border-info-text/30 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || input.trim() === ""}
          className="min-h-11 shrink-0 rounded-xl bg-signal-blue px-4 text-body font-semibold text-white transition-colors hover:bg-info-text disabled:opacity-40"
        >
          보내기
        </button>
      </form>
    </section>
  );
}

export function GuidePanel({ diagnose }: { diagnose: Diagnose }) {
  const [guide, setGuide] = useState<Guide | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setGuide(null);
    setError(null);
    api
      .guide(diagnose.stage)
      .then(setGuide)
      .catch((e: unknown) =>
        setError(e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE),
      );
  }, [diagnose.stage]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : guide === null ? (
        <div
          className="space-y-4"
          role="status"
          aria-label="행동 가이드를 불러오는 중"
        >
          <Skeleton className="h-7 w-80" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-[124px] rounded-xl" />
            <Skeleton className="h-[124px] rounded-xl" />
          </div>
          <Skeleton className="h-[112px] rounded-xl" />
        </div>
      ) : (
        <GuideContent guide={guide} />
      )}
      <ChatSection diagnose={diagnose} />
    </div>
  );
}

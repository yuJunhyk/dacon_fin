"use client";

// 진단 화면: 히어로(신호등·종목·상태·전이등급) + 근접도 게이지 4개 +
// SHAP 설명 카드 + 최근 60일 종가 차트.
// heroOnly 모드는 탭 상단에 상시 노출되는 히어로만 렌더링한다.

import type { Diagnose, ProximityItem, ShapCardData } from "@/lib/api";
import {
  changeColorClass,
  fmtDate,
  fmtNum,
  fmtPct,
  fmtPp,
  fmtProb,
  SIGNAL_LABELS,
  STAGE_EXPLAIN,
  STAGE_LABELS,
  TERM_TIPS,
} from "@/lib/labels";
import { GaugeBar, ratioToSignal } from "@/components/GaugeBar";
import { GradeBadge } from "@/components/GradeBadge";
import { TrafficLight } from "@/components/TrafficLight";
import { PriceChart } from "@/components/PriceChart";
import { InfoTip } from "@/components/InfoTip";
import { StageLadderCompact } from "@/components/StageLadder";
import { ShapBars } from "@/components/ShapBars";
import { WatchButton } from "@/components/WatchButton";

function AlertContextChips({ data }: { data: Diagnose }) {
  const ctx = data.alert_context;
  const chips: { text: string; tone: "red" | "yellow" | "neutral" }[] = [];

  if (ctx.in_warning) {
    chips.push({ text: "투자경고 지정 중", tone: "red" });
  }
  if (ctx.alert_active) {
    chips.push({
      text:
        ctx.days_since_alert !== null
          ? `지정예고 활성 · ${ctx.days_since_alert}일 경과`
          : "지정예고 활성",
      tone: "yellow",
    });
  }
  chips.push({
    text: `최근 15일 투자주의 ${ctx.caution_cnt_15d}회`,
    tone: ctx.caution_cnt_15d > 0 ? "yellow" : "neutral",
  });

  const toneClass = {
    red: "border-danger-text/25 bg-danger-tint text-ink",
    yellow: "border-warn-text/30 bg-warn-tint text-ink",
    neutral: "border-line bg-card-deep text-ink-2",
  } as const;

  return (
    <div className="flex flex-wrap gap-2">
      {chips.map((c) => (
        <span
          key={c.text}
          className={`rounded-full border px-2.5 py-1 text-xs font-medium ${toneClass[c.tone]}`}
        >
          {c.text}
        </span>
      ))}
    </div>
  );
}

function Hero({ data }: { data: Diagnose }) {
  return (
    <section className="rounded-xl border border-line bg-card p-4 md:p-6">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
        <div className="flex items-center gap-4 md:gap-6">
          <TrafficLight signal={data.signal} size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                {data.issue_name}
              </h1>
              <span className="rounded border border-line px-1.5 py-px text-2xs text-ink-3">
                {data.market}
              </span>
              <span className="text-sm tabular-nums text-ink-3">
                {data.issue_code}
              </span>
              <WatchButton code={data.issue_code} size="sm" />
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-3xl font-bold tabular-nums text-ink md:text-num-hero">
                {fmtNum(data.close)}
                <span className="ml-1 text-lg font-medium text-ink-2">원</span>
              </span>
              <span
                className={`text-lg font-semibold tabular-nums ${changeColorClass(data.change_pct)}`}
              >
                {fmtPct(data.change_pct)}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <span className="rounded-full border border-warn-text/30 bg-warn-tint px-2 py-0.5 font-semibold text-ink">
                {data.basis_badge}
              </span>
              <span className="tabular-nums">기준일 {fmtDate(data.as_of)}</span>
            </div>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-line-soft bg-card-deep p-4">
            <p className="text-xs text-ink-3">현재 공식 상태 (KRX 공표 기준)</p>
            <p className="mt-1.5 text-xl font-bold text-ink">
              {STAGE_LABELS[data.stage]}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
              {STAGE_EXPLAIN[data.stage]}
            </p>
          </div>
          <div className="rounded-xl border border-line-soft bg-card-deep p-4">
            <p className="flex items-center gap-1.5 text-xs text-ink-3">
              {data.transition.horizon_days}영업일 내 투자경고 지정 전이 확률
              <InfoTip text={TERM_TIPS.transition} />
            </p>
            <div className="mt-1.5 flex items-center gap-2.5">
              <span className="text-xl font-bold tabular-nums text-ink">
                {fmtProb(data.transition.prob)}
              </span>
              <GradeBadge grade={data.transition.grade} />
            </div>
            <p className="mt-1 text-xs text-ink-3">
              {data.transition.grade_meaning}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-line-soft pt-4">
        <AlertContextChips data={data} />
      </div>

      <div className="mt-5 border-t border-line-soft pt-4">
        <p className="mb-2 text-xs text-ink-3">
          시장경보 단계에서 지금 어디쯤일까요?
        </p>
        <StageLadderCompact current={data.stage} />
      </div>
    </section>
  );
}

function ProximityCard({ item }: { item: ProximityItem }) {
  const clipped = Math.max(0, item.ratio);
  const met = clipped >= 1;
  return (
    <div
      className={`rounded-xl border bg-card p-4 ${
        met ? "border-danger-text/25" : "border-line"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-bold text-ink">{item.name_ko}</p>
        {met && (
          <span className="animate-pulse rounded-full border border-danger-text/25 bg-danger-tint px-2 py-0.5 text-2xs font-bold text-ink">
            요건 충족
          </span>
        )}
      </div>
      <p className="mt-1 text-xs tabular-nums text-ink-3">
        {item.window_days}일 수익률 {fmtPct(item.current_ret_pct)} / 임계값{" "}
        {fmtPct(item.threshold_pct)}
      </p>
      <div className="mt-3 flex items-center gap-2.5">
        <GaugeBar ratio={item.ratio} />
        <span
          className={`w-12 shrink-0 text-right text-sm font-bold tabular-nums ${
            met ? "text-danger-text" : "text-ink"
          }`}
        >
          {Math.round(clipped * 100)}%
        </span>
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-2">
        {met ? (
          "이미 요건 수준에 도달했습니다."
        ) : item.feasible_in_one_day ? (
          <>
            내일{" "}
            <span className="font-semibold text-ink">
              {fmtPct(item.required_next_day_pct)}
            </span>{" "}
            오르면 충족
          </>
        ) : (
          <>
            내일 {fmtPct(item.required_next_day_pct)} 필요 —{" "}
            <span className="text-ink-3">
              가격제한폭(±30%) 안에서는 하루로는 불가
            </span>
          </>
        )}
      </p>
      <span className="sr-only">
        근접도 신호: {SIGNAL_LABELS[ratioToSignal(clipped)]}
      </span>
    </div>
  );
}

function ShapCard({ card }: { card: ShapCardData }) {
  const up = card.delta_pp >= 0;
  const color = up ? "text-up" : "text-down";
  const border = up ? "border-danger-text/25" : "border-info-text/30";
  return (
    <div className={`rounded-xl border bg-card p-4 ${border}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-3">{card.name_ko}</span>
        <span className={`text-sm font-bold tabular-nums ${color}`}>
          {fmtPp(card.delta_pp)}
        </span>
      </div>
      <p className="mt-2 text-sm font-medium leading-relaxed text-ink">
        {card.sentence}
      </p>
      <p className="mt-2 text-2xs tabular-nums text-ink-3">
        {card.feature} = {String(card.value)}
      </p>
    </div>
  );
}

export function DiagnosisView({
  data,
  heroOnly = false,
}: {
  data: Diagnose;
  heroOnly?: boolean;
}) {
  if (heroOnly) return <Hero data={data} />;

  return (
    <div className="space-y-6">
      <section>
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold text-ink">지정 요건 근접도</h2>
          <InfoTip text={TERM_TIPS.proximity} />
          <span className="text-xs text-ink-3">
            규칙 엔진 — 시장감시규정 요건 대비 현재 위치
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {data.proximity.map((item) => (
            <ProximityCard key={item.rule_id} item={item} />
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-baseline gap-2">
          <h2 className="text-lg font-bold text-ink">왜 이런 확률인가요?</h2>
          <span className="text-xs text-ink-3">
            XGBoost + SHAP 기여도 상위 요인
          </span>
        </div>
        {/* 막대(수치)와 카드(소비자 문장)를 함께 둔다 — 어느 한쪽만으로는
            "왜 이 확률인지"가 설명되지 않는다. */}
        <div className="mt-3">
          <ShapBars cards={data.shap_cards} />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {data.shap_cards.map((card) => (
            <ShapCard key={card.feature} card={card} />
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-card p-5">
        <div className="flex items-baseline gap-2">
          <h2 className="text-lg font-bold text-ink">최근 60일 종가</h2>
          <span className="text-xs text-ink-3">전일 종가 기준</span>
        </div>
        <div className="mt-4">
          <PriceChart data={data.price_history} />
        </div>
      </section>
    </div>
  );
}

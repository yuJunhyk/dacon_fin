"use client";

// What-if 시뮬레이터: 등락률 슬라이더(-30~+30, 1~5일) + 경로 프리셋 →
// POST /api/whatif → 일자별 타임라인 + 신호등 미리보기 + 전이 확률 변화.
// 시나리오 변경 시 디바운스 자동 재계산(즉시 반영 데모용).

import { useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type Diagnose,
  type WhatIfDay,
  type WhatIfResult,
} from "@/lib/api";
import {
  fmtNum,
  fmtPct,
  fmtProb,
  fmtProbDelta,
  ruleLabel,
  SIGNAL_LABELS,
  STAGE_LABELS,
} from "@/lib/labels";
import { TrafficLight } from "@/components/TrafficLight";
import { ErrorCard, Skeleton } from "@/components/Feedback";
import { ScenarioChart } from "@/components/ScenarioChart";

const MAX_DAYS = 5;

const PRESETS: { label: string; scenario: number[] }[] = [
  { label: "내일 +15%", scenario: [15] },
  { label: "3일 연속 상한가 +30/+30/+30", scenario: [30, 30, 30] },
  { label: "이틀 보합 0/0", scenario: [0, 0] },
];

function DayCard({ day, inputPct }: { day: WhatIfDay; inputPct?: number }) {
  // 심각도가 올라갈수록 "옅은 틴트 → 진한 채움"으로 넘어간다.
  // 흰 배경에서는 같은 색의 알파 차이로 단계를 구분할 수 없어서,
  // 배경을 채우고 글자를 반전시키는 방식으로 위계를 만든다.
  const banners: { text: string; cls: string }[] = [];
  if (day.alert_triggered)
    banners.push({
      text: "지정예고 요건 충족",
      cls: "bg-warn-tint text-warn-text",
    });
  if (day.designation_triggered)
    banners.push({
      text: "투자경고 지정!",
      cls: "bg-danger-tint text-danger-text ring-1 ring-danger-text/30",
    });
  if (day.risk_triggered)
    banners.push({
      text: "투자위험 지정!",
      cls: "bg-signal-red text-white",
    });
  if (day.halt_triggered)
    banners.push({
      text: "매매거래정지!",
      cls: "bg-danger-text text-white",
    });

  return (
    <div className="flex w-52 shrink-0 flex-col rounded-xl border border-line bg-card-deep p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-body font-bold text-ink">D+{day.day}</span>
        {inputPct !== undefined && (
          <span className="text-label tabular-nums text-ink-2">
            {fmtPct(inputPct, 0)}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-title-2 font-bold tabular-nums text-ink">
        {fmtNum(day.close)}
        <span className="ml-0.5 text-label font-medium text-ink-3">원</span>
      </p>
      {day.hits.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {day.hits.map((rule) => (
            <span
              key={rule}
              className="rounded border border-line px-1.5 py-px text-badge text-ink-2"
              title="이날 새로 충족된 지정예고 요건"
            >
              {ruleLabel(rule)} 요건 충족
            </span>
          ))}
        </div>
      )}
      {banners.length > 0 ? (
        <div className="mt-2.5 space-y-1.5">
          {banners.map((b) => (
            <p
              key={b.text}
              className={`rounded-lg px-2 py-1 text-label font-bold ${b.cls}`}
            >
              {b.text}
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-2.5 text-label text-ink-3">신규 조치 없음</p>
      )}
    </div>
  );
}

function ResultView({
  result,
  diagnose,
  scenario,
}: {
  result: WhatIfResult;
  diagnose: Diagnose;
  scenario: number[];
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-line bg-card p-5">
          <p className="text-label text-ink-3">신호등 변화 미리보기</p>
          <div className="mt-3 flex items-center gap-5">
            <div className="flex flex-col items-center gap-1.5">
              <TrafficLight signal={diagnose.signal} size="sm" />
              <span className="text-label text-ink-2">
                현재 · {STAGE_LABELS[diagnose.stage]}
              </span>
            </div>
            <span aria-hidden className="text-title-2 text-ink-3">
              →
            </span>
            <div className="flex flex-col items-center gap-1.5">
              <TrafficLight signal={result.signal_after} size="sm" />
              <span className="text-label font-semibold text-ink">
                시나리오 후 · {STAGE_LABELS[result.stage_after]}
              </span>
            </div>
            <span className="ml-auto text-label text-ink-3">
              {SIGNAL_LABELS[diagnose.signal]} →{" "}
              {SIGNAL_LABELS[result.signal_after]}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-card p-5">
          <p className="text-label text-ink-3">
            {diagnose.transition.horizon_days}영업일 내 지정 전이 확률 (근사
            재추론)
          </p>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="text-2xl font-bold text-ink">
              {fmtProb(result.prob_after)}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-label font-bold tabular-nums ${
                result.prob_delta >= 0
                  ? "border-danger-text/25 bg-danger-tint text-up"
                  : "border-info-text/30 bg-info-tint text-down"
              }`}
            >
              {fmtProbDelta(result.prob_delta)}
            </span>
            <span className="text-label text-ink-3">
              현재 {fmtProb(diagnose.transition.prob)}
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-body font-bold text-ink">가격 경로와 조치 발동 시점</p>
          <p className="text-label text-ink-3">
            실제 종가 뒤에 시나리오를 이어 붙인 그림입니다
          </p>
        </div>
        <div className="mt-3">
          <ScenarioChart history={diagnose.price_history} days={result.days} />
        </div>
      </div>

      <div>
        <p className="mb-2 text-body font-bold text-ink">일자별 타임라인</p>
        <div className="thin-scroll flex gap-3 overflow-x-auto pb-2">
          {result.days.map((day, i) => (
            <DayCard key={day.day} day={day} inputPct={scenario[i]} />
          ))}
        </div>
      </div>

      {result.assumptions.length > 0 && (
        <ul className="space-y-0.5">
          {result.assumptions.map((a) => (
            <li key={a} className="text-label text-ink-3">
              · 가정: {a}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WhatIfPanel({ diagnose }: { diagnose: Diagnose }) {
  const [scenario, setScenario] = useState<number[]>([15]);
  const [result, setResult] = useState<WhatIfResult | null>(null);
  // 결과를 만든 시나리오 스냅샷 (타임라인 카드의 입력 등락률 표시용)
  const [appliedScenario, setAppliedScenario] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  // 시나리오 변경 → 400ms 디바운스 자동 재계산
  useEffect(() => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .whatif({
          issue_code: diagnose.issue_code,
          as_of: diagnose.as_of,
          scenario,
        })
        .then((r) => {
          if (requestSeq.current === seq) {
            setResult(r);
            setAppliedScenario(scenario);
            setLoading(false);
          }
        })
        .catch((e: unknown) => {
          if (requestSeq.current === seq) {
            setError(
              e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE,
            );
            setLoading(false);
          }
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [scenario, diagnose.issue_code, diagnose.as_of]);

  const setDay = (index: number, value: number) => {
    setScenario((prev) => prev.map((v, i) => (i === index ? value : v)));
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-title-2 font-bold text-ink">
            등락 시나리오를 그려보세요
          </h2>
          <span className="text-label text-ink-3">
            변경 즉시 지정 요건 충족 여부가 재계산됩니다
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => {
            const active =
              p.scenario.length === scenario.length &&
              p.scenario.every((v, i) => v === scenario[i]);
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setScenario([...p.scenario])}
                className={`rounded-full border px-3.5 py-1.5 text-body font-medium transition-colors ${
                  active
                    ? "border-signal-blue bg-info-tint text-ink"
                    : "border-line bg-card-deep text-ink-2 hover:border-info-text/30"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="mt-5 space-y-3">
          {scenario.map((pct, i) => (
            <div key={i} className="flex items-center gap-4">
              <span className="w-10 shrink-0 text-body font-semibold text-ink-2">
                D+{i + 1}
              </span>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={pct}
                onChange={(e) => setDay(i, Number(e.target.value))}
                aria-label={`${i + 1}일차 등락률`}
                className="flex-1"
              />
              <span
                className={`w-14 shrink-0 text-right text-body font-bold tabular-nums ${
                  pct > 0 ? "text-up" : pct < 0 ? "text-down" : "text-ink-2"
                }`}
              >
                {fmtPct(pct, 0)}
              </span>
              {scenario.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setScenario((prev) => prev.filter((_, j) => j !== i))
                  }
                  aria-label={`${i + 1}일차 제거`}
                  className="rounded-lg border border-line px-2 py-1 text-label text-ink-3 transition-colors hover:text-ink"
                >
                  제거
                </button>
              )}
            </div>
          ))}
        </div>

        {scenario.length < MAX_DAYS && (
          <button
            type="button"
            onClick={() => setScenario((prev) => [...prev, 0])}
            className="mt-4 rounded-lg border border-line bg-card-deep px-3.5 py-1.5 text-body font-medium text-ink-2 transition-colors hover:border-info-text/30 hover:text-ink"
          >
            + 하루 추가 (최대 {MAX_DAYS}일)
          </button>
        )}
      </section>

      {error ? (
        <ErrorCard message={error} />
      ) : result === null ? (
        <div
          className="space-y-5"
          role="status"
          aria-label="시나리오를 계산하는 중"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-[132px] rounded-xl" />
            <Skeleton className="h-[132px] rounded-xl" />
          </div>
          <Skeleton className="h-[320px] rounded-xl" />
        </div>
      ) : (
        // 재계산 중에는 이전 결과를 흐리게 유지 (레이아웃 점프 방지)
        <div className={loading ? "opacity-50 transition-opacity" : ""}>
          <ResultView
            result={result}
            diagnose={diagnose}
            scenario={appliedScenario}
          />
        </div>
      )}
    </div>
  );
}

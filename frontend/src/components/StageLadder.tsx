"use client";

// 시장경보 5단계 사다리 — 제도를 처음 보는 사람을 위한 안내 컴포넌트.
// 정성적 풀이(STAGE_EXPLAIN)는 프론트 카피, 제약·요건 원문·과거 통계는 /api/stages에서 가져온다.
// compact: 진단 화면용 한 줄 사다리(현재 단계 강조). full: 홈 아코디언용 상세 설명.

import { useEffect, useState } from "react";
import { api, type Stage, type StagesResponse } from "@/lib/api";
import { STAGE_EXPLAIN, STAGE_LABELS } from "@/lib/labels";

const ORDER: Stage[] = ["normal", "caution", "warning_alert", "warning", "risk"];

const STEP_COLOR: Record<Stage, string> = {
  normal: "bg-signal-blue",
  caution: "bg-signal-blue",
  warning_alert: "bg-signal-yellow",
  warning: "bg-signal-red",
  risk: "bg-signal-red",
};

// 모듈 레벨 캐시 — 페이지 이동해도 1회만 fetch
let stagesCache: StagesResponse | null = null;

export function useStages() {
  const [data, setData] = useState<StagesResponse | null>(stagesCache);
  useEffect(() => {
    if (stagesCache) return;
    api
      .stages()
      .then((res) => {
        stagesCache = res;
        setData(res);
      })
      .catch(() => setData(null));
  }, []);
  return data;
}

/** 진단 화면용 — 현재 단계가 사다리 어디쯤인지 + 현 단계 한 줄 설명 */
export function StageLadderCompact({ current }: { current: Stage }) {
  const idx = ORDER.indexOf(current);
  return (
    <div>
      <ol className="flex items-center gap-1">
        {ORDER.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex w-full items-center">
              <span
                className={`h-1 flex-1 rounded ${i === 0 ? "opacity-0" : i <= idx ? STEP_COLOR[s] : "bg-line"}`}
              />
              <span
                className={`mx-0.5 shrink-0 rounded-full ${i <= idx ? STEP_COLOR[s] : "bg-line"} ${
                  i === idx
                    ? "h-3.5 w-3.5 ring-4 ring-card-deep" // 현재 단계는 크기 + 링으로 표시(흰 배경에선 흰 링이 안 보인다)
                    : "h-2.5 w-2.5"
                }`}
              />
              <span
                className={`h-1 flex-1 rounded ${i === ORDER.length - 1 ? "opacity-0" : i < idx ? STEP_COLOR[ORDER[i + 1]] : "bg-line"}`}
              />
            </div>
            <span
              className={`text-center text-label leading-tight ${i === idx ? "font-bold text-ink" : "text-ink-3"}`}
            >
              {STAGE_LABELS[s]}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 rounded-lg border border-line-soft bg-card-deep px-3.5 py-2.5 text-body leading-relaxed text-ink-2">
        {STAGE_EXPLAIN[current]}
      </p>
    </div>
  );
}

/** 홈 아코디언용 — 단계별 설명 + 제약·요건 원문 + 과거 통계 */
export function StageLadderFull() {
  const data = useStages();
  return (
    <div className="space-y-3">
      <p className="text-body leading-relaxed text-ink-2">
        한국거래소는 이상 과열 종목을 아래 순서로 경보합니다. 단계가 올라갈수록
        실제 거래 제약이 하나씩 늘어납니다.
      </p>
      <ol className="space-y-2">
        {ORDER.map((s, i) => {
          const info = data?.stages.find((x) => x.stage === s);
          return (
            <li
              key={s}
              className="rounded-xl border border-line bg-card-deep p-4"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-label font-bold text-white ${STEP_COLOR[s]}`}
                >
                  {i + 1}
                </span>
                <span className="text-body font-bold text-ink">
                  {STAGE_LABELS[s]}
                </span>
              </div>
              <p className="mt-1.5 text-body leading-relaxed text-ink-2">
                {STAGE_EXPLAIN[s]}
              </p>
              {info && info.restrictions.length > 0 && (
                <p className="mt-2 text-label leading-relaxed text-ink-3">
                  적용 제약: {info.restrictions.join(" · ")}
                </p>
              )}
              {s === "warning_alert" && info?.alert_rules && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-label font-medium text-info-text">
                    지정예고가 나오는 공식 요건 보기 (거래소 규정 원문)
                  </summary>
                  <ul className="mt-1.5 space-y-1 text-label leading-relaxed text-ink-3">
                    {info.alert_rules.map((r) => (
                      <li key={r.name_ko}>
                        · <span className="text-ink-2">{r.name_ko}</span> —{" "}
                        {r.description_ko}
                      </li>
                    ))}
                    {info.within_days !== undefined && (
                      <li>
                        · 예고 후 {info.within_days}영업일 안에 다시 요건을
                        충족하면 투자경고로 지정됩니다.
                      </li>
                    )}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ol>
      {data?.stats && (
        <div className="rounded-xl border border-danger-text/25 bg-danger-tint p-4">
          <p className="text-body font-bold text-ink">
            투자경고, 얼마나 위험한 상태일까요?
          </p>
          <p className="mt-1.5 text-body leading-relaxed text-ink-2">
            {data.stats.period} 실제 투자경고 지정{" "}
            {data.stats.count.toLocaleString()}건을 보면, 지정 후
            10영업일 동안 주가가{" "}
            <strong className="text-ink">
              {Math.round(data.stats.negative_share * 100)}%의 경우 하락
            </strong>
            했고 수익률 중앙값은{" "}
            <strong className="text-ink">{data.stats.median_ret_pct}%</strong>
            였습니다.
          </p>
          <p className="mt-1.5 text-label text-ink-3">{data.stats.note_ko}</p>
        </div>
      )}
    </div>
  );
}

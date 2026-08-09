"use client";

// 홈: ① 데모 프리셋 카드 3장 ② 오늘의 경보 보드(신규 지정·예고 + 과열 상위 20)

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type Board,
  type BoardEvent,
  type Preset,
} from "@/lib/api";
import {
  changeColorClass,
  fmtDate,
  fmtNum,
  fmtPct,
  SIGNAL_LABELS,
} from "@/lib/labels";
import { GaugeBar } from "@/components/GaugeBar";
import { GradeBadge } from "@/components/GradeBadge";
import { SignalDot } from "@/components/TrafficLight";
import { BoardSkeleton, ErrorCard, Skeleton } from "@/components/Feedback";
import { SearchBox } from "@/components/SearchBox";
import { StageLadderFull } from "@/components/StageLadder";

function errMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE;
}

/** 후일담이 실제 내용을 담고 있는지 — 빈 문자열이나 "해제일: -"처럼 값이 비어 있는 형태는 제외 */
function hasEpilogue(text: string | null | undefined): boolean {
  if (!text || text.trim() === "") return false;
  return !/[:：]\s*-\s*$/.test(text.trim());
}

function PresetCards({ presets }: { presets: Preset[] }) {
  const router = useRouter();
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {presets.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => router.push(`/stock/${p.issue_code}?as_of=${p.as_of}`)}
          className="group flex flex-col rounded-xl border border-line bg-card p-5 text-left transition-colors hover:border-signal-blue/60 hover:bg-card-raise"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-base font-bold text-ink">{p.label}</span>
            <span className="rounded-full border border-line bg-card-deep px-2 py-0.5 text-2xs tabular-nums text-ink-3">
              {fmtDate(p.as_of)}
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-2">
            {p.issue_name && <span>{p.issue_name}</span>}
            <span className={`text-xs tabular-nums text-ink-3 ${p.issue_name ? "ml-1.5" : ""}`}>
              종목코드 {p.issue_code}
            </span>
          </p>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            {p.description}
          </p>
          {/* epilogue가 비어 있거나("평온" 프리셋) 값이 없는 형태("해제일: -")면 숨긴다.
              "그 후 —"만 덩그러니 남으면 정보가 빠진 것처럼 보인다. */}
          {hasEpilogue(p.epilogue) && (
            <p className="mt-3 border-l-2 border-signal-yellow/60 pl-2.5 text-xs leading-relaxed text-ink-3">
              그 후 — {p.epilogue}
            </p>
          )}
          <span className="mt-4 text-xs font-semibold text-signal-blue opacity-0 transition-opacity group-hover:opacity-100">
            이 시점으로 진단하기 →
          </span>
        </button>
      ))}
    </div>
  );
}

function EventList({
  title,
  accent,
  items,
  asOf,
}: {
  title: string;
  accent: "red" | "yellow";
  items: BoardEvent[];
  asOf: string;
}) {
  const router = useRouter();
  const dotClass = accent === "red" ? "bg-signal-red" : "bg-signal-yellow";
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dotClass}`} />
        {title}
        <span className="text-xs font-normal tabular-nums text-ink-3">
          {items.length}건
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-ink-3">오늘 신규 지정이 없습니다.</p>
      ) : (
        /* 건수가 한쪽만 많으면(신규 지정 2건 vs 예고 21건) 좌우 높이가 크게 벌어진다 */
        <ul className="thin-scroll mt-2 max-h-[300px] divide-y divide-line-soft overflow-y-auto">
          {items.map((ev) => (
            <li key={`${ev.issue_code}-${ev.designated_date}`}>
              <button
                type="button"
                onClick={() => router.push(`/stock/${ev.issue_code}?as_of=${asOf}`)}
                className="flex w-full items-center gap-2 py-2.5 text-left transition-colors hover:bg-card-raise"
              >
                <span className="text-sm font-medium text-ink">
                  {ev.issue_name}
                </span>
                {ev.market && (
                  <span className="rounded border border-line px-1.5 py-px text-3xs text-ink-3">
                    {ev.market}
                  </span>
                )}
                <span className="ml-auto text-xs tabular-nums text-ink-3">
                  {fmtDate(ev.designated_date)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BoardSection({ board }: { board: Board }) {
  const router = useRouter();
  const go = (code: string) =>
    router.push(`/stock/${code}?as_of=${board.as_of}`);
  return (
    <div className="space-y-4">
      {/* items-start가 없으면 2건짜리 카드가 21건짜리 옆 카드 높이로 늘어나 빈 공간이 생긴다 */}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <EventList
          title="신규 투자경고 지정"
          accent="red"
          items={board.new_warnings}
          asOf={board.as_of}
        />
        <EventList
          title="신규 투자경고 지정예고"
          accent="yellow"
          items={board.new_alerts}
          asOf={board.as_of}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="flex items-baseline gap-2 border-b border-line-soft px-5 py-3.5">
          <h3 className="text-sm font-bold text-ink">과열 근접도 상위 20</h3>
          <span className="text-xs text-ink-3">
            행을 클릭하면 해당 종목 진단으로 이동합니다
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line-soft text-xs text-ink-3">
                <th className="px-5 py-2.5 text-left font-medium">종목</th>
                <th className="px-3 py-2.5 text-right font-medium">종가</th>
                <th className="px-3 py-2.5 text-right font-medium">등락률</th>
                <th className="px-3 py-2.5 text-left font-medium">
                  요건 근접도
                </th>
                <th className="px-3 py-2.5 text-left font-medium">신호</th>
                <th className="px-5 py-2.5 text-left font-medium">전이 등급</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {board.top_proximity.map((row) => (
                <tr
                  key={row.issue_code}
                  onClick={() => go(row.issue_code)}
                  className="group/row cursor-pointer transition-colors hover:bg-card-raise"
                >
                  {/* 행 전체 클릭은 마우스 편의용이고, 키보드 진입 경로는 종목명 버튼이다.
                      tr에 role="button"을 씌우면 표 시맨틱이 깨지므로 쓰지 않는다. */}
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        go(row.issue_code);
                      }}
                      className="font-medium text-ink transition-colors group-hover/row:text-signal-blue"
                    >
                      {row.issue_name}
                    </button>
                    <span className="ml-1.5 rounded border border-line px-1.5 py-px text-3xs text-ink-3">
                      {row.market}
                    </span>
                    <span className="ml-1.5 text-xs tabular-nums text-ink-3">
                      {row.issue_code}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink">
                    {fmtNum(row.close)}
                  </td>
                  <td
                    className={`px-3 py-3 text-right tabular-nums ${changeColorClass(row.change_pct)}`}
                  >
                    {fmtPct(row.change_pct)}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-24">
                        <GaugeBar ratio={row.prox_max} size="sm" />
                      </div>
                      <span className="w-11 text-right text-xs tabular-nums text-ink-2">
                        {Math.round(Math.max(0, row.prox_max) * 100)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-1.5 text-xs text-ink-2">
                      <SignalDot signal={row.signal} />
                      {SIGNAL_LABELS[row.signal]}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <GradeBadge grade={row.prob_grade} size="sm" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [presetsError, setPresetsError] = useState<string | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  const load = useCallback(() => {
    setPresets(null);
    setPresetsError(null);
    setBoard(null);
    setBoardError(null);
    api
      .presets()
      .then(setPresets)
      .catch((e: unknown) => setPresetsError(errMessage(e)));
    api
      .board("latest")
      .then(setBoard)
      .catch((e: unknown) => setBoardError(errMessage(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-10">
      <section className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink md:text-2xl">
            내 종목, 시장경보에 얼마나 가까울까?
          </h1>
          <p className="mt-1.5 text-sm text-ink-2">
            거래소가 공표하기 전에, 지정 요건 근접도를 먼저 확인하세요. 모든
            진단은 전일 종가 기준입니다.
          </p>
        </div>
        <SearchBox large />
        <details className="group rounded-xl border border-line bg-card">
          <summary className="flex cursor-pointer items-center gap-2 px-5 py-3.5 text-sm font-semibold text-ink">
            <span className="text-signal-yellow" aria-hidden>
              💡
            </span>
            시장경보 제도가 처음이신가요? — 지정예고·투자경고가 뭔지 1분 안에
            알아보기
            <span className="ml-auto text-ink-3 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="border-t border-line-soft px-5 py-4">
            <StageLadderFull />
          </div>
        </details>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-ink">
          상황별로 미리 보기
          <span className="ml-2 text-xs font-normal text-ink-3">
            실제 있었던 세 가지 상황을 그 시점 그대로 재현했어요
          </span>
        </h2>
        {presetsError ? (
          <ErrorCard message={presetsError} onRetry={load} />
        ) : presets === null ? (
          <div
            className="grid grid-cols-1 gap-4 md:grid-cols-3"
            role="status"
            aria-label="프리셋을 불러오는 중"
          >
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[236px] rounded-xl" />
            ))}
          </div>
        ) : (
          <PresetCards presets={presets} />
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-lg font-bold text-ink">오늘의 경보 보드</h2>
          {board && (
            <span className="text-xs tabular-nums text-ink-3">
              {fmtDate(board.as_of)} 전일 종가 기준
            </span>
          )}
        </div>
        {boardError ? (
          <ErrorCard message={boardError} onRetry={load} />
        ) : board === null ? (
          <BoardSkeleton />
        ) : (
          <BoardSection board={board} />
        )}
      </section>
    </div>
  );
}

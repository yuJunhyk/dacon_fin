"use client";

// 시장 둘러보기 — 오늘 신규로 지정·예고된 종목과 과열 근접도 상위 20.
// 내 종목을 보는 것이 이 서비스의 본 목적이고, 이 화면은 시장 전체를 훑는 부가 기능이다.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type Board,
  type BoardEvent,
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
import { BoardSkeleton, ErrorCard } from "@/components/Feedback";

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
      <h3 className="flex items-center gap-2 text-cell font-bold text-ink">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dotClass}`} />
        {title}
        <span className="text-label font-normal tabular-nums text-ink-3">
          {items.length}건
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="mt-3 text-cell text-ink-3">오늘 신규 지정이 없습니다.</p>
      ) : (
        /* 건수가 한쪽만 많으면(신규 지정 2건 vs 예고 21건) 좌우 높이가 크게 벌어진다 */
        <ul className="thin-scroll mt-2 max-h-[300px] divide-y divide-line-soft overflow-y-auto">
          {items.map((ev) => (
            <li key={`${ev.issue_code}-${ev.designated_date}`}>
              <button
                type="button"
                onClick={() =>
                  router.push(`/stock/${ev.issue_code}?as_of=${asOf}`)
                }
                className="flex w-full items-center gap-2 py-2.5 text-left transition-colors hover:bg-card-deep"
              >
                <span className="text-cell font-medium text-ink">
                  {ev.issue_name}
                </span>
                {ev.market && (
                  <span className="rounded border border-line px-1.5 py-px text-badge text-ink-3">
                    {ev.market}
                  </span>
                )}
                <span className="ml-auto text-label tabular-nums text-ink-3">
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
          <h3 className="text-cell font-bold text-ink">과열 근접도 상위 20</h3>
          <span className="text-label text-ink-3">
            행을 클릭하면 해당 종목 진단으로 이동합니다
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-cell">
            <thead>
              <tr className="border-b border-line-soft text-label text-ink-3">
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
                  className="group/row cursor-pointer transition-colors hover:bg-card-deep"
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
                      className="font-medium text-ink transition-colors group-hover/row:text-info-text"
                    >
                      {row.issue_name}
                    </button>
                    <span className="ml-1.5 rounded border border-line px-1.5 py-px text-badge text-ink-3">
                      {row.market}
                    </span>
                    <span className="ml-1.5 text-label tabular-nums text-ink-3">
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
                      <span className="w-11 text-right text-label tabular-nums text-ink-2">
                        {Math.round(Math.max(0, row.prox_max) * 100)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-1.5 text-label text-ink-2">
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

export function MarketBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setBoard(null);
    setError(null);
    api
      .board("latest")
      .then(setBoard)
      .catch((e: unknown) =>
        setError(e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE),
      );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-2.5">
        <h1 className="text-xl font-bold tracking-tight text-ink md:text-2xl">
          시장 둘러보기
        </h1>
        {board && (
          <span className="text-label tabular-nums text-ink-3">
            {fmtDate(board.as_of)} 전일 종가 기준
          </span>
        )}
      </div>
      <p className="text-cell text-ink-2">
        오늘 거래소가 새로 지정·예고한 종목과, 지정 요건에 가장 가까운 종목들을
        모았습니다.
      </p>
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : board === null ? (
        <BoardSkeleton />
      ) : (
        <BoardSection board={board} />
      )}
    </div>
  );
}

"use client";

// 내 종목 — 담아둔 종목들의 경보 상태를 한 화면에서 본다.
// 위험한 종목이 위로 오도록 정렬한다(단계 → 근접도). 목적이 "뭐가 위험한지 빨리 보기"다.
// 목록은 브라우저에만 있고, 서버에는 조회 요청만 나간다.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type Stage,
  type WatchItem,
} from "@/lib/api";
import {
  changeColorClass,
  fmtNum,
  fmtPct,
  STAGE_LABELS,
} from "@/lib/labels";
import { useWatchlist, removeWatch, addManyWatch } from "@/lib/watchlist";
import { GaugeBar } from "@/components/GaugeBar";
import { GradeBadge } from "@/components/GradeBadge";
import { SignalDot } from "@/components/TrafficLight";
import { ErrorCard, Skeleton } from "@/components/Feedback";

/** 위험한 단계일수록 큰 값 */
const STAGE_RANK: Record<Stage, number> = {
  risk: 4,
  warning: 3,
  warning_alert: 2,
  caution: 1,
  normal: 0,
};

function byRisk(a: WatchItem, b: WatchItem): number {
  const d = STAGE_RANK[b.stage] - STAGE_RANK[a.stage];
  if (d !== 0) return d;
  return (b.prox_max ?? 0) - (a.prox_max ?? 0);
}

function EmptyState() {
  const [adding, setAdding] = useState(false);

  // 샘플은 프리셋에서 가져온다 — 평온·지정예고·투자경고 세 상태가 골고루 들어 있어
  // 한 번의 클릭으로 이 화면이 무엇을 보여주는지 바로 드러난다.
  const addSamples = useCallback(() => {
    setAdding(true);
    api
      .presets()
      .then((ps) => addManyWatch(ps.map((p) => p.issue_code)))
      .catch(() => {})
      .finally(() => setAdding(false));
  }, []);

  return (
    <div className="rounded-xl border border-line bg-card px-6 py-10 text-center">
      <p className="text-title-3 font-bold text-ink">
        아직 담아둔 종목이 없어요
      </p>
      <p className="mx-auto mt-2 max-w-md text-cell leading-relaxed text-ink-2">
        위 검색창에서 종목을 찾아 <strong className="text-ink">내 종목에 담기</strong>를
        누르면, 여기에서 여러 종목의 경보 상태를 한눈에 볼 수 있어요.
      </p>
      <button
        type="button"
        onClick={addSamples}
        disabled={adding}
        className="mt-5 rounded-xl bg-signal-blue px-4 py-2.5 text-cell font-semibold text-white transition-colors hover:bg-info-text disabled:opacity-40"
      >
        {adding ? "담는 중…" : "어떤 화면인지 샘플로 보기"}
      </button>
      <p className="mt-3 text-label text-ink-3">
        담은 종목은 이 브라우저에만 저장돼요. 서버로 보내지 않습니다.
      </p>
    </div>
  );
}

function Row({ item }: { item: WatchItem }) {
  const router = useRouter();
  const go = () => router.push(`/stock/${item.issue_code}?as_of=latest`);
  const prox = item.prox_max ?? 0;

  return (
    <li
      onClick={go}
      className="group/row flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-card-deep"
    >
      <SignalDot signal={item.signal} />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            go();
          }}
          className="block max-w-full truncate text-left text-cell font-bold text-ink transition-colors group-hover/row:text-info-text"
        >
          {item.issue_name}
        </button>
        <span className="text-label text-ink-3">
          {STAGE_LABELS[item.stage]} · {item.market} {item.issue_code}
        </span>
      </div>

      <div className="hidden w-40 items-center gap-2 sm:flex">
        <div className="flex-1">
          <GaugeBar ratio={prox} size="sm" />
        </div>
        <span className="w-11 shrink-0 text-right text-label tabular-nums text-ink-2">
          {Math.round(Math.max(0, prox) * 100)}%
        </span>
      </div>

      <div className="w-[4rem] shrink-0">
        <GradeBadge grade={item.prob_grade} size="sm" />
      </div>

      <div className="w-24 shrink-0 text-right">
        {item.close !== null && (
          <div className="text-cell font-semibold tabular-nums text-ink">
            {fmtNum(item.close)}
          </div>
        )}
        {item.change_pct !== null && (
          <div
            className={`text-label tabular-nums ${changeColorClass(item.change_pct)}`}
          >
            {fmtPct(item.change_pct)}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          removeWatch(item.issue_code);
        }}
        aria-label={`${item.issue_name} 내 종목에서 빼기`}
        className="w-[2.75rem] shrink-0 rounded-lg py-1 text-label text-ink-3 transition-colors hover:bg-card-deep hover:text-danger-text"
      >
        빼기
      </button>
    </li>
  );
}

export function Watchlist() {
  const { codes, ready } = useWatchlist();
  const [items, setItems] = useState<WatchItem[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (codes.length === 0) {
      setItems([]);
      setMissing([]);
      return;
    }
    let alive = true;
    api
      .watchlist(codes)
      .then((res) => {
        if (!alive) return;
        setItems(res.items);
        setMissing(res.missing);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE);
      });
    return () => {
      alive = false;
    };
  }, [codes, ready]);

  if (!ready || items === null) {
    return <Skeleton className="h-40 rounded-xl" />;
  }
  if (error) return <ErrorCard message={error} />;
  if (codes.length === 0) return <EmptyState />;

  const sorted = [...items].sort(byRisk);
  const risky = sorted.filter((i) => i.stage !== "normal").length;

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      {/* 요약 한 줄 + 범례 한 줄이던 것을 한 줄로 합쳤다. 막대·배지가 무엇인지는
          컬럼 라벨로 옮겨 문장을 없앤다. */}
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-line-soft px-4 py-3">
        <span className="text-title-3 font-semibold text-ink">
          {risky > 0 ? `${risky}개가 경보 상태` : "모두 안정"}
        </span>
        <span className="text-label text-ink-3">
          전체 {items.length}개 · 위험한 순서
        </span>
      </div>
      <div className="hidden items-center gap-3 border-b border-line-soft px-4 py-1.5 text-label text-ink-3 sm:flex">
        <span className="h-2.5 w-2.5 shrink-0" aria-hidden />
        <span className="flex-1">종목</span>
        <span className="w-40">요건 근접도</span>
        <span className="w-[4rem]">전이 등급</span>
        <span className="w-24 text-right">종가 · 등락</span>
        <span className="w-[2.75rem]" aria-hidden />
      </div>
      <ul className="divide-y divide-line-soft">
        {sorted.map((item) => (
          <Row key={item.issue_code} item={item} />
        ))}
      </ul>
      {missing.length > 0 && (
        <p className="border-t border-line-soft px-4 py-2.5 text-label text-ink-3">
          조회할 수 없는 종목 {missing.length}개는 표시하지 않았어요 (상장폐지
          등으로 최신 시세가 없는 경우예요).
        </p>
      )}
    </div>
  );
}

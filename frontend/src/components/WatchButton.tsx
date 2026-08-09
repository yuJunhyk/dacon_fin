"use client";

// 내 종목 담기/빼기 토글. 진단 화면과 목록 어디서든 같은 상태를 본다.

import {
  useWatchlist,
  toggleWatch,
  WATCHLIST_MAX,
} from "@/lib/watchlist";

export function WatchButton({
  code,
  size = "md",
}: {
  code: string;
  size?: "md" | "sm";
}) {
  const { codes, ready } = useWatchlist();
  const watched = codes.includes(code);
  const full = !watched && codes.length >= WATCHLIST_MAX;
  const pad = size === "md" ? "px-3.5 py-2 text-body" : "px-2.5 py-1.5 text-label";

  return (
    <button
      type="button"
      onClick={() => toggleWatch(code)}
      disabled={!ready || full}
      title={
        full ? `내 종목은 최대 ${WATCHLIST_MAX}개까지 담을 수 있어요` : undefined
      }
      aria-pressed={watched}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg font-semibold transition-colors disabled:opacity-40 ${pad} ${
        watched
          ? "bg-info-tint text-info-text hover:bg-card-deep"
          : "bg-signal-blue text-white hover:bg-info-text"
      }`}
    >
      <span aria-hidden>{watched ? "✓" : "+"}</span>
      {watched ? "담김" : "내 종목에 담기"}
    </button>
  );
}

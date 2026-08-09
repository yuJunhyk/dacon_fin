"use client";

// 용어 옆에 붙는 "?" 툴팁 — 호버/포커스/탭으로 열리는 초보자용 설명.

import { useState } from "react";

export function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label="용어 설명"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        className="flex h-4 w-4 items-center justify-center rounded-full border border-line text-badge font-bold text-ink-3 transition-colors hover:border-info-text/30 hover:text-info-text"
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-6 z-40 w-64 -translate-x-1/2 rounded-lg border border-line bg-card-raise p-3 text-label font-normal leading-relaxed text-ink-2 shadow-pop"
        >
          {text}
        </span>
      )}
    </span>
  );
}

// 전이 확률 3등급(낮음/유의/높음) 배지 — 색 + 한글 라벨 병기

import type { ProbGrade } from "@/lib/api";
import { GRADE_LABELS, GRADE_TO_SIGNAL, SIGNAL_COLORS } from "@/lib/labels";

export function GradeBadge({
  grade,
  size = "md",
}: {
  grade: ProbGrade;
  size?: "md" | "sm";
}) {
  const color = SIGNAL_COLORS[GRADE_TO_SIGNAL[grade]];
  const pad = size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold text-ink ${pad}`}
      style={{ borderColor: `${color}66`, background: `${color}1f` }}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: color }}
      />
      {GRADE_LABELS[grade]}
    </span>
  );
}

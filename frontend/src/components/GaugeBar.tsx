// 요건 근접도 게이지바. 채움 색이 심각도(파랑→노랑→빨강)를 나타내고,
// 트랙은 같은 색의 옅은 단계로 깔아 상태가 바 전체에서 읽히게 한다.

import type { Signal } from "@/lib/api";
import { SIGNAL_COLORS } from "@/lib/labels";

export function ratioToSignal(ratio: number): Signal {
  if (ratio >= 1) return "red";
  if (ratio >= 0.5) return "yellow";
  return "blue";
}

interface GaugeBarProps {
  /** 임계값 대비 비율. 1.0 = 100% (음수는 0으로 클립) */
  ratio: number;
  size?: "md" | "sm";
}

export function GaugeBar({ ratio, size = "md" }: GaugeBarProps) {
  const clipped = Math.max(0, ratio);
  const over = clipped >= 1;
  const color = SIGNAL_COLORS[ratioToSignal(clipped)];
  const fillPct = Math.min(clipped, 1) * 100;
  const height = size === "md" ? "h-2.5" : "h-1.5";

  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clipped * 100)}
      aria-label={`요건 근접도 ${Math.round(clipped * 100)}%`}
      className={`relative w-full ${height} overflow-hidden rounded-full`}
      style={{ background: `${color}26` }}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${fillPct}%`,
          background: color,
          boxShadow: over ? `0 0 8px 1px ${color}99` : undefined,
        }}
      />
    </div>
  );
}

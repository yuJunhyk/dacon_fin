// 요건 근접도 게이지바. 채움 색이 심각도(파랑→앰버→빨강)를 나타낸다.
// 트랙은 중립 회색으로 고정한다 — 흰 배경에서 신호색의 옅은 알파는(특히 앰버가)
// 흰색과 거의 같아져 게이지의 최대치 맥락이 사라지기 때문이다.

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
      className={`relative w-full ${height} overflow-hidden rounded-full bg-card-deep`}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${fillPct}%`,
          background: color,
          // 요건 충족(100% 초과)은 발광 대신 끝단 강조로 알린다.
          // 고정 rgba를 쓰면 다크에서 사라지므로 텍스트 색을 섞어 쓴다.
          boxShadow: over
            ? "inset -3px 0 0 0 color-mix(in srgb, var(--color-ink) 30%, transparent)"
            : undefined,
        }}
      />
    </div>
  );
}

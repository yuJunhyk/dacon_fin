// 서비스 상징인 세로 3구 신호등. 활성 램프만 발광(glow), 나머지는 dim.
// 색만으로 상태를 전달하지 않도록 사용처에서 반드시 한글 라벨을 병기한다.

import type { Signal } from "@/lib/api";
import { SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/labels";

const LAMP_ORDER: Signal[] = ["red", "yellow", "blue"]; // 실제 신호등 배치(적색 상단)

/** 꺼진 램프: 해당 신호색을 케이스 배경에 아주 옅게 섞는다.
 *  섞는 대상이 토큰이라 라이트/다크 어느 쪽에서도 "꺼진 느낌"이 유지된다. */
function dimFill(signal: Signal): string {
  return `color-mix(in oklab, ${SIGNAL_COLORS[signal]} 16%, var(--color-card-deep))`;
}

/** 색에 투명도를 입힌다. CSS 변수에는 hex 알파 접미사(#rrggbbAA)를 붙일 수 없다. */
function alpha(color: string, pct: number): string {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}

interface TrafficLightProps {
  signal: Signal;
  /** lg: 히어로용(램프 44px), sm: 요약용(램프 18px) */
  size?: "lg" | "sm";
}

export function TrafficLight({ signal, size = "lg" }: TrafficLightProps) {
  const lampPx = size === "lg" ? 44 : 18;
  const pad = size === "lg" ? "p-3.5" : "p-1.5";
  const gap = size === "lg" ? "gap-3" : "gap-1.5";

  return (
    <div
      role="img"
      aria-label={`신호등: ${SIGNAL_LABELS[signal]}`}
      className={`inline-flex flex-col items-center ${gap} ${pad} rounded-2xl border border-line bg-card-deep`}
    >
      {LAMP_ORDER.map((lamp) => {
        const active = lamp === signal;
        const color = SIGNAL_COLORS[lamp];
        return (
          <span
            key={lamp}
            className={`rounded-full ${active ? "lamp-active" : ""}`}
            style={{
              width: lampPx,
              height: lampPx,
              background: active
                ? `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.32), ${color} 62%)`
                : dimFill(lamp),
              // 흰 배경에서는 발광으로 켜짐을 표현할 수 없다.
              // 활성은 색 링 + 옅은 그림자로 띄우고, 비활성은 안쪽 테두리로 눌러 둔다.
              boxShadow: active
                ? `0 0 0 ${Math.max(2, lampPx * 0.07)}px ${alpha(color, 22)}`
                : `inset 0 0 0 1px ${alpha("var(--color-ink-3)", 18)}`,
            }}
          />
        );
      })}
    </div>
  );
}

/** 테이블·요약용 신호 점 (항상 옆에 텍스트 라벨을 두는 용도) */
export function SignalDot({ signal }: { signal: Signal }) {
  const color = SIGNAL_COLORS[signal];
  return (
    <span
      role="img"
      aria-label={`신호: ${SIGNAL_LABELS[signal]}`}
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: color, boxShadow: `0 0 0 3px ${alpha(color, 16)}` }}
    />
  );
}

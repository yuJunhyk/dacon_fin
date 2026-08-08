// 서비스 상징인 세로 3구 신호등. 활성 램프만 발광(glow), 나머지는 dim.
// 색만으로 상태를 전달하지 않도록 사용처에서 반드시 한글 라벨을 병기한다.

import type { Signal } from "@/lib/api";
import { SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/labels";

const LAMP_ORDER: Signal[] = ["red", "yellow", "blue"]; // 실제 신호등 배치(적색 상단)

const DIM_FILLS: Record<Signal, string> = {
  red: "#311a20",
  yellow: "#31301a",
  blue: "#182339",
};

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
      className={`inline-flex flex-col items-center ${gap} ${pad} rounded-2xl border border-line bg-card-deep shadow-[inset_0_2px_8px_rgba(0,0,0,0.55)]`}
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
                ? `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.4), ${color} 60%)`
                : DIM_FILLS[lamp],
              boxShadow: active
                ? `0 0 ${lampPx * 0.55}px ${lampPx * 0.16}px ${color}59`
                : "inset 0 1px 3px rgba(0,0,0,0.5)",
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
      style={{ background: color, boxShadow: `0 0 6px 1px ${color}66` }}
    />
  );
}

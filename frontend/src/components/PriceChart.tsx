"use client";

// 최근 60영업일 종가 라인 차트 (단일 시리즈 — 범례 없음, 제목이 시리즈명을 대신함)
// 마크 스펙: 2px 라인, 면적 워시 ~8%, 수평 헤어라인 그리드, 크로스헤어 툴팁,
// 활성 점은 표면색 2px 링. 텍스트는 텍스트 토큰만 사용.

import {
  Area,
  ComposedChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PricePoint } from "@/lib/api";
import { changeColorClass, fmtDate, fmtNum, fmtPct } from "@/lib/labels";

// 색은 globals.css의 @theme 토큰을 그대로 참조한다. hex를 재선언하면
// 팔레트를 바꿀 때 차트만 옛 색으로 남는다(실제로 --color-ink-3 상향 때 발생).
// SVG presentation attribute는 CSS 변수를 그대로 해석한다.
const LINE = "var(--color-signal-blue)";
const GRID = "var(--color-line)";
const TICK = "var(--color-ink-3)";
const SURFACE = "var(--color-card)";
const CURSOR = "var(--color-line)";

function shortDate(yyyymmdd: string): string {
  if (!/^\d{8}$/.test(yyyymmdd)) return yyyymmdd;
  return `${yyyymmdd.slice(4, 6)}.${yyyymmdd.slice(6, 8)}`;
}

interface TooltipContentProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}

function PriceTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as PricePoint | undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border border-line bg-card-raise px-3 py-2 shadow-lg">
      <p className="text-label text-ink-3">{fmtDate(point.date)}</p>
      <p className="mt-0.5 text-body font-bold tabular-nums text-ink">
        {fmtNum(point.close)}원
      </p>
      <p className={`text-label tabular-nums ${changeColorClass(point.change_pct)}`}>
        {fmtPct(point.change_pct)}
      </p>
    </div>
  );
}

export function PriceChart({ data }: { data: PricePoint[] }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            tick={{ fill: TICK, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={48}
          />
          <YAxis
            domain={["auto", "auto"]}
            tickFormatter={(v: number) => fmtNum(v)}
            tick={{ fill: TICK, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={64}
          />
          <Tooltip
            content={<PriceTooltip />}
            cursor={{ stroke: CURSOR, strokeWidth: 1 }}
          />
          <Area
            type="linear"
            dataKey="close"
            stroke={LINE}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={LINE}
            fillOpacity={0.14}
            activeDot={{ r: 4, fill: LINE, stroke: SURFACE, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

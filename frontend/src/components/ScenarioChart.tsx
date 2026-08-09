"use client";

// What-if 경로 차트: 실제 최근 종가(실선) 뒤에 시나리오 종가(점선)를 이어 붙인다.
// 지정예고·투자경고·투자위험·거래정지가 발동한 날에는 점을 키우고 라벨을 얹어,
// "이렇게 가면 며칠째에 무슨 조치가 나오는가"가 한눈에 보이게 한다.
// 색은 globals.css의 @theme 토큰을 참조한다(hex 재선언 금지).

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PricePoint, WhatIfDay } from "@/lib/api";
import { fmtNum } from "@/lib/labels";

const ACTUAL = "var(--color-signal-blue)";
const PROJECTED = "var(--color-signal-yellow)";
const TRIGGER = "var(--color-signal-red)";
const GRID = "var(--color-line)";
const TICK = "var(--color-ink-3)";
const SURFACE = "var(--color-card)";

/** 시나리오 구간에서 보여줄 과거 실제 종가 길이 */
const HISTORY_TAIL = 20;

interface Row {
  label: string;
  actual: number | null;
  projected: number | null;
  /** 그날 발동한 가장 무거운 조치 (없으면 null) */
  triggered: string | null;
}

/** 한 날에 여러 조치가 겹치면 가장 무거운 것만 라벨로 쓴다 */
function triggerLabel(day: WhatIfDay): string | null {
  if (day.halt_triggered) return "거래정지";
  if (day.risk_triggered) return "투자위험";
  if (day.designation_triggered) return "투자경고";
  if (day.alert_triggered) return "지정예고";
  return null;
}

function shortDate(yyyymmdd: string): string {
  if (!/^\d{8}$/.test(yyyymmdd)) return yyyymmdd;
  return `${yyyymmdd.slice(4, 6)}.${yyyymmdd.slice(6, 8)}`;
}

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: Row;
}

/** 조치가 발동한 날만 강조. 나머지는 작은 점. */
function ScenarioDot({ cx, cy, payload }: DotProps) {
  if (cx === undefined || cy === undefined || !payload) return <g />;
  if (!payload.triggered) {
    return <circle cx={cx} cy={cy} r={2.5} fill={PROJECTED} />;
  }
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill={TRIGGER}
        stroke={SURFACE}
        strokeWidth={2}
      />
      <text
        x={cx}
        y={cy - 12}
        textAnchor="middle"
        fontSize={10}
        fontWeight={700}
        fill={TRIGGER}
      >
        {payload.triggered}
      </text>
    </g>
  );
}

interface TooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}

function ScenarioTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as Row | undefined;
  if (!row) return null;
  const value = row.projected ?? row.actual;
  if (value === null || value === undefined) return null;
  const isScenario = row.projected !== null && row.actual === null;
  return (
    <div className="rounded-lg border border-line bg-card-raise px-3 py-2 shadow-lg">
      <p className="text-label text-ink-3">
        {row.label}
        {isScenario ? " · 가정" : ""}
      </p>
      <p className="mt-0.5 text-body font-bold tabular-nums text-ink">
        {fmtNum(value)}원
      </p>
      {row.triggered && (
        <p className="mt-0.5 text-label font-bold text-up">{row.triggered}</p>
      )}
    </div>
  );
}

export function ScenarioChart({
  history,
  days,
}: {
  history: PricePoint[];
  days: WhatIfDay[];
}) {
  const tail = history.slice(-HISTORY_TAIL);
  const rows: Row[] = tail.map((p) => ({
    label: shortDate(p.date),
    actual: p.close,
    projected: null,
    triggered: null,
  }));

  // 마지막 실제 종가에 시나리오 값도 채워야 두 선이 끊기지 않고 이어진다.
  const boundary = rows.length > 0 ? rows[rows.length - 1] : null;
  if (boundary) boundary.projected = boundary.actual;

  for (const d of days) {
    rows.push({
      label: `D+${d.day}`,
      actual: null,
      projected: d.close,
      triggered: triggerLabel(d),
    });
  }

  return (
    <div>
      <div className="h-[240px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={rows}
            margin={{ top: 20, right: 12, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
            <XAxis
              dataKey="label"
              tick={{ fill: TICK, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={["auto", "auto"]}
              tickFormatter={(v: number) => fmtNum(v)}
              tick={{ fill: TICK, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={64}
            />
            {boundary && (
              <ReferenceLine
                x={boundary.label}
                stroke={TICK}
                strokeDasharray="3 3"
                label={{
                  value: "오늘",
                  position: "insideTopLeft",
                  fill: TICK,
                  fontSize: 10,
                }}
              />
            )}
            <Tooltip content={<ScenarioTooltip />} />
            <Area
              type="linear"
              dataKey="actual"
              stroke={ACTUAL}
              strokeWidth={2}
              fill={ACTUAL}
              fillOpacity={0.14}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
            <Line
              type="linear"
              dataKey="projected"
              stroke={PROJECTED}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={<ScenarioDot />}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-ink-3">
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-0.5 w-4 rounded"
            style={{ background: ACTUAL }}
          />
          실제 종가
        </span>
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-0.5 w-4 rounded"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${PROJECTED} 0 4px, transparent 4px 7px)`,
            }}
          />
          시나리오(가정)
        </span>
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2 w-2 rounded-full"
            style={{ background: TRIGGER }}
          />
          조치 발동일
        </span>
      </div>
    </div>
  );
}

"use client";

// 진단 대시보드 컨테이너: 진단 데이터 로드 + 탭(진단 / What-if / 행동 가이드) 전환.
// 세 패널을 모두 마운트해 두고 hidden으로 전환한다(챗·시나리오 상태 유지).

import { useCallback, useEffect, useState } from "react";
import {
  api,
  ApiError,
  BACKEND_DOWN_MESSAGE,
  type Diagnose,
} from "@/lib/api";
import { useDisclaimer } from "@/components/AppShell";
import { DashboardSkeleton, ErrorCard } from "@/components/Feedback";
import { DiagnosisView } from "./DiagnosisView";
import { WhatIfPanel } from "./WhatIfPanel";
import { GuidePanel } from "./GuidePanel";

type TabId = "diagnosis" | "whatif" | "guide";

const TABS: { id: TabId; label: string }[] = [
  { id: "diagnosis", label: "진단" },
  { id: "whatif", label: "What-if 시뮬레이터" },
  { id: "guide", label: "행동 가이드" },
];

export function StockDashboard({ code, asOf }: { code: string; asOf: string }) {
  const [data, setData] = useState<Diagnose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("diagnosis");
  const { setDisclaimer } = useDisclaimer();

  const load = useCallback(() => {
    setData(null);
    setError(null);
    api
      .diagnose(code, asOf)
      .then((d) => {
        setData(d);
        if (d.disclaimer) setDisclaimer(d.disclaimer);
      })
      .catch((e: unknown) =>
        setError(e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE),
      );
  }, [code, asOf, setDisclaimer]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (data === null) return <DashboardSkeleton />;

  return (
    <div className="space-y-6">
      <DiagnosisView data={data} heroOnly />

      <div
        role="tablist"
        aria-label="대시보드 화면 전환"
        className="thin-scroll flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-card p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`min-h-11 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-colors md:px-4 ${
              tab === t.id
                ? "bg-card-raise text-ink shadow-sm"
                : "text-ink-3 hover:text-ink-2"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 세 패널을 모두 마운트한 채 display로만 전환한다(챗·시나리오 입력 유지).
          숨김을 hidden 속성이 아닌 클래스로 두면, 다시 보일 때 등장 모션이 재생된다. */}
      <div
        id="panel-diagnosis"
        role="tabpanel"
        className={tab === "diagnosis" ? "fade-rise" : "hidden"}
      >
        <DiagnosisView data={data} />
      </div>
      <div
        id="panel-whatif"
        role="tabpanel"
        className={tab === "whatif" ? "fade-rise" : "hidden"}
      >
        <WhatIfPanel diagnose={data} />
      </div>
      <div
        id="panel-guide"
        role="tabpanel"
        className={tab === "guide" ? "fade-rise" : "hidden"}
      >
        <GuidePanel diagnose={data} />
      </div>
    </div>
  );
}

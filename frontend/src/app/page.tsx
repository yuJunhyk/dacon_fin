"use client";

// 홈 — 사람들이 이 서비스를 여는 두 가지 이유에만 집중한다.
//   ① 내가 가진 종목이 지금 어떤 상태인지 (내 종목)
//   ② 사려는 종목이 지금 어떤 상태인지 (검색)
// 경보 보드·과열 상위 20 같은 시장 전체 목록은 /market으로 분리했다.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, BACKEND_DOWN_MESSAGE, type Preset } from "@/lib/api";
import { fmtDate } from "@/lib/labels";
import { ErrorCard, Skeleton } from "@/components/Feedback";
import { SearchBox } from "@/components/SearchBox";
import { StageLadderFull } from "@/components/StageLadder";
import { Watchlist } from "@/components/Watchlist";

/** 후일담이 실제 내용을 담고 있는지 — 빈 문자열이나 "해제일: -"처럼 값이 비어 있는 형태는 제외 */
function hasEpilogue(text: string | null | undefined): boolean {
  if (!text || text.trim() === "") return false;
  return !/[:：]\s*-\s*$/.test(text.trim());
}

function PresetCards({ presets }: { presets: Preset[] }) {
  const router = useRouter();
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {presets.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => router.push(`/stock/${p.issue_code}?as_of=${p.as_of}`)}
          className="group flex flex-col rounded-xl border border-line bg-card p-5 text-left transition-colors hover:border-info-text/30 hover:bg-card-deep"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-title-3 font-bold text-ink">{p.label}</span>
            <span className="rounded-full border border-line bg-card-deep px-2 py-0.5 text-label tabular-nums text-ink-3">
              {fmtDate(p.as_of)}
            </span>
          </div>
          <p className="mt-1 text-body text-ink-2">
            {p.issue_name && <span>{p.issue_name}</span>}
            <span
              className={`text-label tabular-nums text-ink-3 ${p.issue_name ? "ml-1.5" : ""}`}
            >
              종목코드 {p.issue_code}
            </span>
          </p>
          <p className="mt-3 text-body leading-relaxed text-ink-2">
            {p.description}
          </p>
          {/* epilogue가 비어 있거나("평온" 프리셋) 값이 없는 형태("해제일: -")면 숨긴다.
              "그 후 —"만 덩그러니 남으면 정보가 빠진 것처럼 보인다. */}
          {hasEpilogue(p.epilogue) && (
            <p className="mt-3 border-l-2 border-warn-text/30 pl-2.5 text-label leading-relaxed text-ink-3">
              그 후 — {p.epilogue}
            </p>
          )}
          <span className="mt-4 text-label font-semibold text-info-text opacity-0 transition-opacity group-hover:opacity-100">
            이 시점으로 진단하기 →
          </span>
        </button>
      ))}
    </div>
  );
}

export default function HomePage() {
  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [presetsError, setPresetsError] = useState<string | null>(null);

  const load = useCallback(() => {
    setPresets(null);
    setPresetsError(null);
    api
      .presets()
      .then(setPresets)
      .catch((e: unknown) =>
        setPresetsError(
          e instanceof ApiError ? e.message : BACKEND_DOWN_MESSAGE,
        ),
      );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-10">
      <section className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink md:text-2xl">
            내 종목, 시장경보에 얼마나 가까울까?
          </h1>
          <p className="mt-1.5 text-body text-ink-2">
            거래소가 공표하기 전에, 지정 요건 근접도를 먼저 확인하세요. 모든
            진단은 전일 종가 기준입니다.
          </p>
        </div>
        <SearchBox large />
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-title-2 font-bold text-ink">내 종목</h2>
          <span className="text-label text-ink-3">
            담아둔 종목의 경보 상태를 한눈에
          </span>
        </div>
        <Watchlist />
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-title-2 font-bold text-ink">
            상황별로 미리 보기
            <span className="ml-2 text-label font-normal text-ink-3">
              실제 있었던 세 가지 상황을 그 시점 그대로 재현했어요
            </span>
          </h2>
        </div>
        {presetsError ? (
          <ErrorCard message={presetsError} onRetry={load} />
        ) : presets === null ? (
          <div
            className="grid grid-cols-1 gap-4 md:grid-cols-3"
            role="status"
            aria-label="프리셋을 불러오는 중"
          >
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[236px] rounded-xl" />
            ))}
          </div>
        ) : (
          <PresetCards presets={presets} />
        )}
      </section>

      <section className="space-y-4">
        <details className="group rounded-xl border border-line bg-card">
          <summary className="flex cursor-pointer items-center gap-2 px-5 py-3.5 text-body font-semibold text-ink">
            <span className="text-warn-text" aria-hidden>
              💡
            </span>
            시장경보 제도가 처음이신가요? — 지정예고·투자경고가 뭔지 1분 안에
            알아보기
            <span className="ml-auto text-ink-3 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="border-t border-line-soft px-5 py-4">
            <StageLadderFull />
          </div>
        </details>

        <Link
          href="/market"
          className="flex items-center justify-between rounded-xl border border-line bg-card px-5 py-3.5 transition-colors hover:bg-card-deep"
        >
          <span className="text-body font-semibold text-ink">
            시장 전체는 어떤 상황인가요?
            <span className="ml-2 text-label font-normal text-ink-3">
              오늘 신규 지정·예고와 과열 근접도 상위 20
            </span>
          </span>
          <span className="text-body font-semibold text-info-text">
            시장 둘러보기 →
          </span>
        </Link>
      </section>
    </div>
  );
}

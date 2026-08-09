"use client";

// 공통 셸: 헤더(서비스명 + "전일 종가 기준" 배지) / 푸터(면책 문구).
// 진단 응답의 disclaimer를 푸터에 반영하기 위해 컨텍스트로 관리한다.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useMemo, useState } from "react";
import { DEFAULT_DISCLAIMER } from "@/lib/api";
import { SearchBox } from "@/components/SearchBox";

interface DisclaimerContextValue {
  disclaimer: string;
  setDisclaimer: (text: string) => void;
}

const DisclaimerContext = createContext<DisclaimerContextValue>({
  disclaimer: DEFAULT_DISCLAIMER,
  setDisclaimer: () => {},
});

export function useDisclaimer(): DisclaimerContextValue {
  return useContext(DisclaimerContext);
}

/** 헤더 로고: 가로 3구 미니 신호등 글리프 */
function LogoGlyph() {
  return (
    <span
      aria-hidden
      className="inline-flex items-center gap-[3px] rounded-full border border-line bg-card-deep px-2 py-[7px]"
    >
      <span className="h-2 w-2 rounded-full bg-signal-red" />
      <span className="h-2 w-2 rounded-full bg-signal-yellow" />
      <span className="h-2 w-2 rounded-full bg-signal-blue" />
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [disclaimer, setDisclaimer] = useState(DEFAULT_DISCLAIMER);
  const ctx = useMemo(() => ({ disclaimer, setDisclaimer }), [disclaimer]);
  // 홈에는 대형 검색창이 이미 있으므로 헤더 검색은 그 외 화면에서만 띄운다.
  const showHeaderSearch = usePathname() !== "/";

  return (
    <DisclaimerContext.Provider value={ctx}>
      <header className="sticky top-0 z-40 border-b border-line-soft bg-bg/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1280px] items-center gap-3 px-4 py-3 md:gap-4 md:px-6 md:py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoGlyph />
            <span className="whitespace-nowrap text-base font-bold tracking-tight md:text-[17px]">
              테마주 과열 신호등
            </span>
          </Link>
          <span
            className="hidden shrink-0 whitespace-nowrap rounded-full border border-signal-yellow/40 bg-signal-yellow/10 px-2.5 py-1 text-xs font-semibold text-ink sm:inline"
            title="모든 진단은 전일 종가를 기준으로 계산됩니다"
          >
            전일 종가 기준
          </span>
          {/* 진단 화면에서도 다른 종목을 바로 찾을 수 있어야 한다 —
              "내 종목을 내가 먼저 본다"가 이 서비스의 출발점이기 때문이다. */}
          {showHeaderSearch ? (
            <div className="ml-auto hidden w-full justify-end md:flex">
              <SearchBox
                className="max-w-[300px]"
                placeholder="다른 종목 검색"
              />
            </div>
          ) : (
            <span className="ml-auto hidden text-xs text-ink-3 md:block">
              KRX 시장경보 지정 요건 근접도 진단
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-6 md:py-8">
        {children}
      </main>

      <footer className="mt-8 border-t border-line-soft">
        <div className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-6">
          <p className="text-xs leading-relaxed text-ink-2">{disclaimer}</p>
          <p className="mt-2 text-xs text-ink-3">
            데이터: KIND 투자유의안내 · 금융위원회 시세 오픈API · KRX
            시장감시규정 — 전 화면 전일 종가 기준
          </p>
        </div>
      </footer>
    </DisclaimerContext.Provider>
  );
}

"use client";

// 종목 검색창 — 이름 부분일치/코드 전방일치, 디바운스 자동완성 드롭다운.
// 결과 선택 시 최신 기준일 진단으로 이동한다. 캐시에 있는 종목(유가증권·코스닥)만 검색된다.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, type SearchResult } from "@/lib/api";
import { fmtNum, fmtPct, changeColorClass, STAGE_LABELS } from "@/lib/labels";
import { SignalDot } from "@/components/TrafficLight";

export function SearchBox({
  large = false,
  className = "max-w-xl",
  placeholder = "종목명 또는 종목코드 검색 — 예: 삼성전자, 005930",
}: {
  large?: boolean;
  /** 컨테이너 폭 제어 (헤더 상주형은 좁게) */
  className?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);

  // 디바운스 검색
  useEffect(() => {
    const query = q.trim();
    if (query.length < 1) {
      setResults(null);
      setOpen(false);
      return;
    }
    const seq = ++seqRef.current;
    const t = setTimeout(() => {
      api
        .search(query)
        .then((res) => {
          if (seqRef.current !== seq) return; // 늦게 도착한 이전 요청 무시
          setResults(res.results);
          setFailed(false);
          setOpen(true);
          setActive(-1);
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setResults([]);
          setFailed(true);
          setOpen(true);
        });
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  // 바깥 클릭 시 닫기
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const go = (code: string) => {
    setOpen(false);
    setQ("");
    router.push(`/stock/${code}?as_of=latest`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open || results === null) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = active >= 0 ? results[active] : results[0];
      if (pick) go(pick.issue_code);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={boxRef} className={`relative w-full ${className}`}>
      <div
        className={`flex items-center gap-2.5 rounded-xl border border-line bg-card transition-colors focus-within:border-info-text/30 ${large ? "px-4 py-3.5" : "px-3 py-2"}`}
      >
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          className={`shrink-0 fill-none stroke-ink-3 ${large ? "h-5 w-5" : "h-4 w-4"}`}
          strokeWidth="1.8"
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m14 14 3.5 3.5" strokeLinecap="round" />
        </svg>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => results !== null && setOpen(true)}
          placeholder={placeholder}
          aria-label="종목 검색"
          className={`w-full bg-transparent text-ink placeholder:text-ink-3 focus:outline-none ${large ? "text-title-3" : "text-cell"}`}
        />
      </div>

      {open && results !== null && (
        <div className="absolute z-30 mt-2 w-full overflow-hidden rounded-xl border border-line bg-card-raise shadow-pop">
          {results.length === 0 ? (
            <p className="px-4 py-3.5 text-cell text-ink-2">
              {failed
                ? "검색에 실패했어요. 백엔드 연결을 확인해 주세요."
                : "검색 결과가 없어요. 유가증권·코스닥 상장 주식만 진단할 수 있어요 (ETF·ELW 제외)."}
            </p>
          ) : (
            <ul>
              {results.map((r, i) => (
                <li key={r.issue_code}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(r.issue_code)}
                    className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left ${i === active ? "bg-card-deep" : ""}`}
                  >
                    <SignalDot signal={r.signal} />
                    <span className="text-cell font-medium text-ink">
                      {r.issue_name}
                    </span>
                    <span className="text-label tabular-nums text-ink-3">
                      {r.issue_code}
                    </span>
                    <span className="rounded border border-line px-1.5 py-px text-badge text-ink-3">
                      {r.market}
                    </span>
                    <span className="ml-auto text-label text-ink-3">
                      {STAGE_LABELS[r.stage]}
                    </span>
                    {r.close !== null && (
                      <span className="w-20 text-right text-label tabular-nums text-ink-2">
                        {fmtNum(r.close)}
                      </span>
                    )}
                    {r.change_pct !== null && (
                      <span
                        className={`w-14 text-right text-label tabular-nums ${changeColorClass(r.change_pct)}`}
                      >
                        {fmtPct(r.change_pct)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

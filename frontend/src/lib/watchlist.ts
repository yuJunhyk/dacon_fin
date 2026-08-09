"use client";

// 내 종목 저장소 — 종목코드만 브라우저(localStorage)에 담는다.
// 보유수량·매입가 같은 개인 금융정보는 받지 않고, 서버로도 보내지 않는다.
// 이 서비스가 보여주는 것은 손익이 아니라 경보 상태이기 때문이다.

import { useEffect, useState } from "react";

const KEY = "dacon_fin.watchlist.v1";
/** 백엔드 WATCHLIST_MAX와 같은 값 */
export const WATCHLIST_MAX = 20;
/** 같은 탭 안의 다른 컴포넌트에 변경을 알리는 이벤트 (storage 이벤트는 다른 탭에만 온다) */
const CHANGE_EVENT = "watchlist:change";

function read(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return []; // 손상된 값이면 조용히 빈 목록으로 시작한다
  }
}

function write(codes: string[]): string[] {
  if (typeof window === "undefined") return codes;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(codes));
  } catch {
    // 사파리 프라이빗 모드 등 저장이 막힌 환경 — 화면 동작은 유지한다
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  return codes;
}

export function getWatchlist(): string[] {
  return read();
}

export function isWatched(code: string): boolean {
  return read().includes(code);
}

/** 이미 있거나 상한을 넘으면 아무것도 하지 않는다 */
export function addWatch(code: string): string[] {
  const cur = read();
  if (cur.includes(code) || cur.length >= WATCHLIST_MAX) return cur;
  return write([...cur, code]);
}

export function removeWatch(code: string): string[] {
  return write(read().filter((c) => c !== code));
}

export function toggleWatch(code: string): string[] {
  return read().includes(code) ? removeWatch(code) : addWatch(code);
}

/** 샘플 담기처럼 여러 종목을 한 번에 추가 (중복·상한은 자동 처리) */
export function addManyWatch(codes: string[]): string[] {
  const next = [...read()];
  for (const code of codes) {
    if (next.length >= WATCHLIST_MAX) break;
    if (!next.includes(code)) next.push(code);
  }
  return write(next);
}

/**
 * 관심종목 구독 훅.
 * SSR과 첫 렌더에서는 빈 배열을 돌려주고(hydration 불일치 방지),
 * 마운트 후 실제 값을 읽는다. `ready`가 false인 동안에는 "비어 있음"과
 * "아직 안 읽음"을 구분해야 하므로 빈 상태 UI를 그리지 않는다.
 */
export function useWatchlist(): { codes: string[]; ready: boolean } {
  const [codes, setCodes] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sync = () => setCodes(read());
    sync();
    setReady(true);
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener("storage", sync); // 다른 탭에서 바뀐 경우
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return { codes, ready };
}

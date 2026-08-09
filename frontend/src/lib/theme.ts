"use client";

// 테마 선택 — 기본은 OS 설정을 따르고(system), 사용자가 고르면 그 값을 브라우저에 저장한다.
// data-theme 속성이 붙으면 globals.css의 [data-theme="dark"|"light"] 블록이 미디어쿼리를 이긴다.

import { useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";

/** layout.tsx의 깜빡임 방지 스크립트와 같은 키를 쓴다 */
export const THEME_KEY = "dacon_fin.theme.v1";
const CHANGE_EVENT = "theme:change";

export function getTheme(): Theme {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply(theme: Theme): void {
  const el = document.documentElement;
  if (theme === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", theme);
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === "system") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 저장이 막힌 환경에서도 이번 세션 동안은 적용된다
  }
  apply(theme);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

/** light → dark → system 순환 */
export function nextTheme(current: Theme): Theme {
  return current === "light" ? "dark" : current === "dark" ? "system" : "light";
}

/**
 * SSR과 첫 렌더에서는 "system"을 돌려주고(hydration 불일치 방지),
 * 마운트 후 실제 값을 읽는다. `ready`가 false인 동안에는 아이콘을 확정하지 않는다.
 */
export function useTheme(): { theme: Theme; ready: boolean } {
  const [theme, setThemeState] = useState<Theme>("system");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sync = () => setThemeState(getTheme());
    sync();
    setReady(true);
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return { theme, ready };
}

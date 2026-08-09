"use client";

// 테마 토글 — 밝게 → 어둡게 → 시스템 설정 순환.

import { nextTheme, setTheme, useTheme, type Theme } from "@/lib/theme";

const LABEL: Record<Theme, string> = {
  light: "밝게",
  dark: "어둡게",
  system: "시스템 설정",
};

const ICON: Record<Theme, string> = {
  light: "☀",
  dark: "☾",
  system: "◐",
};

export function ThemeToggle() {
  const { theme, ready } = useTheme();

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme(theme))}
      // 마운트 전에는 아이콘을 확정하지 않는다(서버·클라이언트 렌더 불일치 방지)
      aria-label={`화면 테마: ${LABEL[theme]}. 눌러서 ${LABEL[nextTheme(theme)]}로 바꾸기`}
      title={`화면 테마 — ${LABEL[theme]}`}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-title-3 text-ink-2 transition-colors hover:bg-card-deep hover:text-ink"
    >
      <span aria-hidden>{ready ? ICON[theme] : ICON.system}</span>
    </button>
  );
}

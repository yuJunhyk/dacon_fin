import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "테마주 과열 신호등",
  description:
    "한국거래소 시장경보 지정 요건 근접도 진단과 거래 제약 안내 — 전일 종가 기준",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-bg text-ink">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

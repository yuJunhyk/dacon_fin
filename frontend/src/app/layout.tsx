import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

// Pretendard Variable (SIL OFL) — 자체 호스팅이라 외부 CDN 요청이 없다(운영 비용 0 원칙).
// weight 45~920은 Pretendard Variable의 가변 축 범위다.
const pretendard = localFont({
  src: "../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  weight: "45 920",
  display: "swap",
  variable: "--font-pretendard",
});

export const metadata: Metadata = {
  title: "테마주 과열 신호등",
  description:
    "한국거래소 시장경보 지정 요건 근접도 진단과 거래 제약 안내 — 전일 종가 기준",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`h-full antialiased ${pretendard.variable}`}>
      <body className="min-h-full flex flex-col bg-bg text-ink">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

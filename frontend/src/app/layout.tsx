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

// 저장된 테마를 첫 페인트 전에 적용한다. 이게 없으면 라이트로 한 번 그려진 뒤
// 다크로 바뀌어 화면이 번쩍인다. lib/theme.ts와 같은 키를 쓴다.
const THEME_INIT = `try{var t=localStorage.getItem('dacon_fin.theme.v1');if(t==='dark'||t==='light'){document.documentElement.setAttribute('data-theme',t)}}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // 아래 인라인 스크립트가 hydration 전에 data-theme을 붙이므로, 서버 HTML과
    // 클라이언트 DOM의 <html> 속성이 달라진다. 문서 권장대로 이 요소에서만 경고를 끈다
    // (suppressHydrationWarning은 한 단계 깊이에만 적용되어 자식 트리에는 영향이 없다).
    <html
      lang="ko"
      suppressHydrationWarning
      className={`h-full antialiased ${pretendard.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-full flex flex-col bg-bg text-ink">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

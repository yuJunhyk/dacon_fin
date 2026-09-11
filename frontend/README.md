# frontend — 테마주 과열 신호등 화면

Next.js 16 (App Router) + React 19 + Tailwind CSS 4.
프로젝트 전체 개요와 백엔드 실행 방법은 [루트 README](../README.md)를 참조한다.

## 실행

백엔드(`:8000`)가 먼저 떠 있어야 한다. 화면은 백엔드가 없으면 안내 메시지를 표시한다.

```bash
npm ci
npm run dev      # http://localhost:3000
```

## 화면 구성

| 경로 | 파일 | 내용 |
|---|---|---|
| `/` | `src/app/page.tsx` | 홈 — 종목 검색, 관심종목 진단 요약 |
| `/market` | `src/app/market/page.tsx` | 시장 목록 — 등급별 종목 보드 |
| `/stock/[code]` | `src/app/stock/[code]/page.tsx` | 종목 상세 — 신호등·SHAP·What-if·행동 가이드 |

종목 상세는 네 개 패널로 나뉜다.

- `components/stock/DiagnosisView.tsx` — 신호등 등급, 요건 근접도 게이지, SHAP 기여도 막대
- `components/stock/WhatIfPanel.tsx` — 등락 시나리오 입력 → 규칙 판정·모델 확률 동시 갱신
- `components/stock/GuidePanel.tsx` — 단계별 거래 제약 안내와 대비 체크리스트
- `components/stock/StockDashboard.tsx` — 위 패널들의 조립·상태 관리

## 구조

```
src/app/          라우트, 전역 스타일(globals.css), 레이아웃
src/components/   공용 UI — 신호등, 게이지, 등급 뱃지, 차트, 검색, 관심종목
src/lib/api.ts    백엔드 API 클라이언트 및 응답 타입
src/lib/labels.ts 등급·단계·피처명의 한국어 표기
src/lib/theme.ts  라이트/다크 테마 (시스템 설정 기본 + 토글)
src/lib/watchlist.ts  관심종목 로컬 저장
```

## 규칙

- 사용자 대면 텍스트는 한국어, 코드 식별자는 영어.
- 모든 진단 화면에 **"전일 종가 기준"** 배지와 투자 권유 아님 면책 문구를 유지한다.
- 제도 요건·거래 제약 수치는 백엔드가 구조화 JSON에서 내려주는 값만 표시한다. 화면에서 수치를 만들어 내지 않는다.
- 폰트(Pretendard)는 npm 패키지에서 자체 호스팅한다. 외부 CDN을 호출하지 않는다.

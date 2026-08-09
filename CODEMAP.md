# CODEMAP — 코드 안내

이 문서는 **코드를 처음 읽는 사람**을 위한 지도다. 기능·범위의 기준 문서는 `challenge-spec.md`이고,
이 문서는 "어느 폴더에 무엇이 있고, 데이터가 어떻게 흘러 화면에 닿는가"만 다룬다.

---

## 0. 이 서비스가 하는 일 (30초)

한국거래소는 이상 과열 종목을 **투자주의 → 투자경고 지정예고 → 투자경고 → 투자위험** 순으로 경보한다.
지정 요건은 "5일간 60% 상승"처럼 **수치로 미리 공표**되어 있고, 지정되면 **증거금 100%·신용융자 금지** 같은
거래 제약이 자동으로 걸린다.

이 서비스는 그 요건을 코드로 재현해, 투자자가 **지정되기 전에** 자기 종목이 얼마나 가까운지를 보게 한다.

설계는 **2트랙**이다. 코드를 읽을 때 이 구분을 계속 염두에 두면 이해가 빠르다.

| | 트랙 A — 규칙 엔진 | 트랙 B — XGBoost |
|---|---|---|
| 무엇을 | **오늘** 요건을 충족했는지 판정 | **앞으로 10영업일 내** 지정될 확률 |
| 방식 | 결정론적. 시행세칙 수치를 그대로 계산 | 학습 모델. 라벨은 거래소 공표 이벤트 |
| 코드 | `backend/rules_engine.py` | `jobs/train_model.py` → `model/` |
| 설명 방식 | 요건 원문 인용 | SHAP → 소비자 문장 |

> **"규칙은 오늘을 판정하고, 모델은 내일을 예측한다."** — 두 트랙이 같은 일을 반복하지 않는 이유다.

---

## 1. 전체 구조

```
dacon_fin/
├── jobs/          데이터 파이프라인 (수집 → 피처 → 학습 → 캐시)   1,227줄
├── backend/       FastAPI 서빙 (엔드포인트 9개)                    881줄
├── frontend/      Next.js 16 화면 (App Router)                    3,590줄
├── data/
│   ├── raw/       원본 수집 데이터                           ~124MB
│   ├── features/  학습·검증·테스트 피처                       ~36MB
│   ├── cache/     서빙용 사전계산 캐시                        ~11MB
│   ├── rules_krx.json          지정 요건 수치의 유일한 출처
│   └── krx_restrictions.json   거래 제약 문구의 유일한 출처
├── model/         학습 산출물 (부스터·보정기·피처목록·지표)
├── docs/          API 계약 문서
├── challenge-spec.md   기능·범위의 단일 기준 문서 (SSoT)
├── CLAUDE.md      프로젝트 컨텍스트 진입점
└── .claude/       작업 규칙·서브에이전트 정의
```

**중요한 원칙 하나** — 제도 수치(요건 임계값, 거래 제약)는 **JSON 두 개에만** 있다.
`rules_engine.py`에도, 프론트에도 수치를 적지 않는다. 규정이 개정되면 JSON만 고친다.

---

## 2. 데이터 흐름

```
[금융위 시세 오픈API]                    [KIND 투자유의안내 (HTML)]
         │                                        │
  jobs/collect_prices.py                 jobs/collect_alerts.py
         │                                        │
  data/raw/prices_{2020..2026}.parquet    data/raw/alerts_{caution,warning,risk}.csv
  data/raw/index_daily.parquet                    │
         └────────────────────┬───────────────────┘
                              ▼
                  jobs/build_features.py
        그리드 구성 → 수정주가 재구성 → 피처 27개 → 라벨 → 시간 분할
                              ▼
        data/features/{train,valid,test,recent_2026}.parquet
                              ▼
                   jobs/train_model.py
              XGBoost → isotonic 보정 → SHAP
                              ▼
        model/{xgb_model.json, isotonic.pkl, feature_list.json, metrics.json}
                              ▼
                jobs/build_serving_cache.py          ← 야간 배치 역할
        피처 재계산 + 모델 추론 + 규칙 판정 + 프리셋 선정
                              ▼
        data/cache/{snapshots,shap,windows}.parquet + {board,presets,stats}.json
                              ▼
                  backend/main.py  (기동 시 전부 메모리 로드)
                              ▼
                  frontend/  (REST, /api/* 프록시)
```

**서빙은 캐시만 읽는다.** 진단 화면은 실시간 추론을 하지 않는다 — 외부 API가 죽어도 데모가 돌아가야 하기 때문이다.
유일한 실시간 추론은 `POST /api/whatif`다(가상 시나리오라 미리 계산할 수 없다).

---

## 3. `jobs/` — 데이터 파이프라인

실행 순서대로. 전부 `.venv/bin/python jobs/<파일>.py` 로 돌린다.

| 스크립트 | 하는 일 | 입력 → 출력 |
|---|---|---|
| `collect_prices.py` | 금융위 시세 오픈API에서 일별 시세·지수 수집. 영업일당 1콜, 연도별 체크포인트 | `.env`의 API 키 → `data/raw/prices_{year}.parquet`, `index_daily.parquet` |
| `collect_alerts.py` | KIND 투자유의안내 크롤링(EUC-KR HTML, 3년 단위 분할). **인증키 불필요** | KIND → `data/raw/alerts_{caution,warning,risk}.csv` |
| `build_features.py` | 피처 27개 + 라벨 생성, 시간 분할 | raw + `rules_krx.json` → `data/features/*.parquet` |
| `train_model.py` | XGBoost 학습 + 확률 보정 + 베이스라인 비교 | features → `model/*` |
| `build_serving_cache.py` | 서빙 캐시 빌드. 피처 재계산 + 추론 + 규칙 판정 + 프리셋 선정 | raw + model + 규칙 JSON → `data/cache/*` |

### 꼭 봐야 할 함수

**`build_features.py`**
- **`add_adjusted_close()`** — 이 파이프라인에서 가장 조심스러운 함수다. 등락률로 계산한 기대 종가와 실제 종가가
  5% 넘게 벌어지면 권리락(무상증자·액면분할·병합)으로 보고, 과거 종가를 누적곱으로 소급 조정한다.
  이게 없으면 무상증자가 "-57% 폭락"으로 잡혀 요건 판정이 무너진다.
- `build_grid()` — 종목 × 영업일 그리드. 거래 없는 날은 종가 ffill.
- `add_label()` — 전방 10영업일 내 투자경고 지정 여부. **누적합 차분**으로 계산한다.

**누수 방지** (`build_features.py`)
- 시간 분할: 학습 2021~2024 / 검증 2025H1 / 테스트 2025H2 / 2026은 데모용
- 학습·검증 구간 끝에서 **10영업일 엠바고** 제거 (`EMBARGO_TD`) — 라벨 산정 기간과 같은 길이
- 데이터 끝 10영업일은 `label_censored`로 표시해 학습·평가에서 제외
- **유니버스 제한**: `(15일 내 투자주의) ∪ (지정예고 후 10일 이내) ∪ (근접도 ≥ 30%)`, 단 이미 투자경고 지정 중인 날은 제외

**`build_serving_cache.py`**
- `pick_presets()` — 데모용 프리셋 3종(평온/지정예고/투자경고)을 실제 사례에서 자동 선정.
  시세가 존재하는 날인지 검사하고, 근접도가 높은 종목을 우선한다.

---

## 4. `backend/` — 서빙

기동: `.venv/bin/uvicorn backend.main:app --port 8000`

| 메서드 · 경로 | 역할 |
|---|---|
| `GET /api/presets` | 데모 프리셋 3종 |
| `GET /api/search?q=` | 종목명 부분일치 / 코드 전방일치 (최대 10건) |
| `GET /api/watchlist?codes=` | 관심종목 일괄 조회. **서버는 목록을 저장하지 않는다** |
| `GET /api/stages` | 5단계 사다리 + 요건·제약 원문 + 과거 통계 |
| `GET /api/board?as_of=` | 신규 지정·예고, 근접도 상위 20 |
| `GET /api/diagnose/{code}?as_of=` | 진단 (트랙 A + 트랙 B + SHAP + 60일 종가) |
| `POST /api/whatif` | 가상 등락 경로 → 규칙 재판정 + 확률 재추론 |
| `GET /api/guide/{stage}` | 단계별 거래 제약 원문 |
| `POST /api/chat` | 규칙 기반 Q&A (키가 있으면 LLM 경로) |

### 모듈별

**`main.py` (519줄)** — 기동 시 캐시·모델을 전역으로 전부 메모리에 올린다(`SNAPSHOTS`, `SHAP`, `WINDOWS`, `BOOSTER`, `ISO` …).
- **`rescale_to_actual()`** — 수정주가 시계열을 as_of 당일 실제 종가에 재정박한다. `adj_close`는 데이터 마지막 날에
  정박해 과거를 소급 조정한 값이라, 과거 시점을 조회하면 그 시점에 없던 미래 권리변동 스케일이 나온다.
  (실제로 히어로는 474원인데 차트는 4,739원을 그리던 버그가 있었다.) 상수를 곱하는 것이라 수익률·근접도·모델 피처는 불변이다.
- `POST /api/chat`은 **`ANTHROPIC_API_KEY`가 없으면 항상 규칙 기반 답변**을 낸다. 기본 경로에 LLM이 없다 — 운영 비용 0 원칙.

**`rules_engine.py` (178줄)** — 트랙 A. **수치 하드코딩이 없다.** 전부 JSON에서 읽는다.
- `rule_proximity()` — 4유형 근접도 + `required_next_day_pct` 역산 + `feasible_in_one_day`(±30% 제한폭 내 가능 여부)
- `resolve_stage()` / `resolve_signal()` — 상태·신호등 판정
- `whatif()` — 일자별 시뮬레이션. 예고 → 지정 → 위험 → 거래정지를 순서대로 판정

**`shap_text.py` (78줄)** — SHAP 값을 소비자 문장으로 바꾸는 결정적 템플릿. LLM을 쓰지 않는다.

**`verify_rules.py` (106줄)** — 규칙 엔진이 실제 지정 사례를 얼마나 재현하는지 검증하는 독립 스크립트. 서빙에서 호출되지 않는다.

---

## 5. `data/` — 데이터

### 규칙 JSON (제도 수치의 유일한 출처)

```
rules_krx.json
├── warning_alert_rules[4]      지정예고 요건 4유형
│   └── {id:"ultra_short_surge", window_days:3, close_return_threshold_pct:100}
├── warning_designation         예고 → 지정 전이 조건 (within_days_after_alert: 10)
├── risk_designation_rules[3]   투자위험 요건
├── amendments                  개정 이력 (2025-12-29 시행)
└── out_of_scope_mvp            MVP에서 다루지 않는 요건

krx_restrictions.json
├── stages.{caution, warning_alert, warning, risk}
│   └── restrictions[] {id:"margin_100", name_ko:"위탁증거금 100% 납부", description_ko:…}
├── halt_trigger                2일 누적 40% → 거래정지
└── disclaimer_ko               면책 문구
```

### 캐시 (`data/cache/`)

| 파일 | 규모 | 용도 |
|---|---|---|
| `snapshots.parquet` | 8,297행 × 39열 | as_of별 종목 스냅샷 (종가·상태·확률·근접도) |
| `shap.parquet` | 41,485행 × 6열 | 종목별 SHAP 상위 5요인 |
| `windows.parquet` | 581,698행 × 6열 | 종목당 최근 70영업일 종가 (차트·규칙 판정용) |
| `board.json` | as_of 3개 | 경보 보드 |
| `presets.json` | 3종 | 데모 프리셋 |
| `stats.json` | — | 투자경고 지정 후 10영업일 수익률 통계 (1,503건, 중앙값 −5.08%, 하락 60.3%) |

### 원본·피처

- `data/raw/` — 시세 parquet 7개(2020~2026), 지수 1개, KIND CSV 3개
- `data/features/` — train 133,411행 / valid 19,778행 / test 19,025행 / recent_2026 46,293행 (각 36열)

---

## 6. `model/` — 학습 산출물

| 파일 | 내용 |
|---|---|
| `xgb_model.json` | XGBoost 부스터 |
| `isotonic.pkl` | 확률 보정기 (raw score → 실제 확률) |
| `feature_list.json` | 피처 27개의 순서 (추론 시 순서가 맞아야 한다) |
| `metrics.json` | 성능 지표 |

**성능** (테스트 = 2025 하반기, 학습에 쓰지 않은 구간):

- PR-AUC **0.4985** / ROC-AUC 0.8745 / 기저율 5.81%
- 베이스라인 대비: 규칙 근접도 단독 0.3026, 5일 수익률 단독 0.2299, 예고 상태 단독 0.1238 — **전부 상회**
- 등급 컷: `high`(≥0.30) 정밀도 56.6% · 재현율 37.4% / `elevated`(≥0.10) 정밀도 37.5% · 재현율 58.7%
- SHAP 중요도 1위 `prox_max`(0.578), 2위 `days_since_alert`(0.325)

> 규칙 베이스라인(0.3026)을 모델(0.4985)이 상회한다는 점이 **2트랙 설계의 근거**다.
> 규칙만으로 되는 일이면 모델이 필요 없다.

---

## 7. `frontend/` — 화면

Next.js 16 App Router + Tailwind CSS v4(CSS-first, `tailwind.config` 파일 없음) + recharts.
`/api/*`는 `next.config.ts`의 rewrite로 `127.0.0.1:8000`에 프록시된다(`localhost`는 Node에서 IPv6로 풀려 실패한다).

### 라우트

| 경로 | 파일 | 화면 |
|---|---|---|
| `/` | `app/page.tsx` (174줄) | 홈 — 검색 + **내 종목** + 프리셋 + 제도 설명 |
| `/market` | `app/market/page.tsx` (9줄) | 시장 둘러보기 — 경보 보드 + 근접도 상위 20 |
| `/stock/[code]` | `app/stock/[code]/page.tsx` (10줄) | 진단 대시보드 (얇은 래퍼) |

홈은 **사용자가 이 서비스를 여는 두 가지 이유**(내 종목 상태 / 사려는 종목 상태)만 남기고,
목록·랭킹은 `/market`으로 분리했다.

### 컴포넌트

**화면 단위**
| 파일 | 줄 | 역할 |
|---|---|---|
| `stock/StockDashboard.tsx` | 107 | 진단 데이터 로드 + 히어로 상시노출 + 3탭 컨테이너 |
| `stock/DiagnosisView.tsx` | 262 | 히어로(신호등·종가·상태·확률) + 근접도 게이지 4개 + SHAP + 60일 차트 |
| `stock/WhatIfPanel.tsx` | 358 | 등락 시나리오 슬라이더 → 경로 차트 + 일자별 타임라인 |
| `stock/GuidePanel.tsx` | 398 | 거래 제약 카드 + 전후 비교 + 과거 통계 + 규칙 기반 챗 |
| `MarketBoard.tsx` | 234 | 경보 보드 + 상위 20 테이블 |
| `Watchlist.tsx` | 224 | 내 종목 목록 (위험한 순서 정렬, 빈 상태 = 샘플 담기) |

**공용 부품**
| 파일 | 줄 | 역할 |
|---|---|---|
| `AppShell.tsx` | 117 | 헤더(로고·메뉴·검색·테마토글) / 푸터(면책) |
| `SearchBox.tsx` | 170 | 종목 자동완성 (디바운스, stale 응답 무시, 키보드 탐색) |
| `StageLadder.tsx` | 158 | 5단계 사다리 — compact(진단용) / full(홈 아코디언용) |
| `ShapBars.tsx` | 100 | SHAP 기여도 막대 + 소비자 문장 |
| `ScenarioChart.tsx` | 239 | 실제 종가 + 시나리오 경로, 조치 발동일 마커 |
| `PriceChart.tsx` | 100 | 60일 종가 차트 |
| `TrafficLight.tsx` | 74 | 신호등 3구 + `SignalDot` |
| `GaugeBar.tsx` | 50 | 요건 근접도 게이지 |
| `GradeBadge.tsx` | 38 | 전이 등급 배지 |
| `Feedback.tsx` | 87 | 스켈레톤 · 스피너 · 오류 카드 |
| `InfoTip.tsx` | 34 | 용어 툴팁 |
| `WatchButton.tsx` | 42 | 내 종목 담기/빼기 |
| `ThemeToggle.tsx` | 34 | 밝게 → 어둡게 → 시스템 순환 |

**`src/lib/`**
| 파일 | 줄 | 역할 |
|---|---|---|
| `api.ts` | 291 | API 계약 타입 + fetch 헬퍼. **백엔드 응답 스키마의 프론트 쪽 정의** |
| `labels.ts` | 130 | 한글 라벨·색상 맵·포맷터. 색은 hex가 아니라 `var(--color-*)` 참조 |
| `watchlist.ts` | 95 | 내 종목 저장 (localStorage, 종목코드만) |
| `theme.ts` | 67 | 테마 선택 저장 |

### 디자인 토큰 (`app/globals.css`, 309줄)

색·타이포·그림자가 전부 `@theme` 블록에 있다. **컴포넌트에 hex를 적지 않는다.**

- 색: 표면 3단계 / 텍스트 3단계 / 신호 3색(면·텍스트·틴트) / 상승·하락
- 타이포: `text-body`(17px) · `text-body-sm`(15) · `text-cell`(14) · `text-label`(13) · `text-badge`(11, 하한)
  → **크기가 곧 "읽어야 하는 글인지"를 뜻한다.** 17px로 못 올릴 문장은 화면에서 뺄 문장이다.
- 다크: `prefers-color-scheme`와 `[data-theme="dark"]` 양쪽에 같은 값. 토큰만 갈아끼우면 색 지정 413건이 따라온다.

---

## 8. 실행

```bash
# 백엔드 (8000)
.venv/bin/uvicorn backend.main:app --port 8000

# 프론트 (3000)
cd frontend && npm run dev
```

**파이프라인 전체 재현** (처음부터):

```bash
.venv/bin/python jobs/collect_prices.py     # 시세 (API 키 필요, 오래 걸림)
.venv/bin/python jobs/collect_alerts.py     # 경보 이력 (키 불필요)
.venv/bin/python jobs/build_features.py
.venv/bin/python jobs/train_model.py
.venv/bin/python jobs/build_serving_cache.py
```

**환경변수** (`.env`)
- `DATA_GO_KR_API_KEY` — 공공데이터포털 키. `collect_prices.py`에서만 쓴다.
  Encoding/Decoding 키 어느 쪽을 넣어도 코드가 자동 정규화한다.
- `ANTHROPIC_API_KEY` — **선택**. 설정하면 `/api/chat`이 LLM 경로로 바뀐다. 없으면 규칙 기반으로 동작한다.
  (`.env.example`에 없으니 문서화 보완 여지가 있다.)

---

## 9. 처음 읽는다면 이 순서로

1. `challenge-spec.md` §1, §4 — 무엇을 만드는지
2. `data/rules_krx.json` — 제도 수치. 이게 모든 판정의 출발점이다
3. `backend/rules_engine.py` — 트랙 A. 짧고(178줄) 결정론적이라 이해가 빠르다
4. `jobs/build_features.py`의 `add_adjusted_close()`와 라벨·분할 부분 — 트랙 B의 전제
5. `backend/main.py`의 `/api/diagnose` — 캐시에서 응답이 조립되는 과정
6. `frontend/src/lib/api.ts` — 화면이 기대하는 데이터 모양
7. `frontend/src/components/stock/DiagnosisView.tsx` — 그 데이터가 그려지는 곳

---

## 10. 알아두면 좋은 함정

실제로 겪었던 것들이다. 코드에 주석으로도 남겨 뒀다.

| 함정 | 증상 | 대응 |
|---|---|---|
| **anaconda numpy 충돌** | pandas import 실패 | 반드시 `.venv/bin/python`. 시스템 python 금지 |
| **`adj_close` 정박 지점** | 과거 시점 조회 시 차트가 히어로 종가의 10배 | `main.py:rescale_to_actual()`이 as_of 당일 종가로 재정박 |
| **권리락 미조정** | 무상증자가 −57% 폭락으로 잡힘 | `add_adjusted_close()` |
| **색·수치 이중 소스** | 팔레트를 바꿨는데 차트만 옛 색 | 색은 `var(--color-*)`, 제도 수치는 JSON에서만 |
| **`localhost` 프록시 실패** | ECONNREFUSED ::1 | `next.config.ts`에 `127.0.0.1` 고정 |
| **headless 브라우저로 dev 서버 캡처** | 화면이 스켈레톤에서 멈춤 | HMR 실패로 hydration이 안 된다. `next start`로 프로덕션 빌드를 띄워 확인 |
| **테마 스크립트와 hydration** | `data-theme` 불일치 경고 | `<html suppressHydrationWarning>` |
| **의존성 명세 부재** | 다른 머신에서 재현 불가 | `requirements.txt`가 **없다**. 현재는 `.venv`에 직접 설치된 상태 (fastapi 0.141, xgboost 3.4.0, shap 0.52.0, pandas 3.0.5, scikit-learn 1.9.0) |

---

## 11. 지금 비어 있는 것

- **`requirements.txt` / `pyproject.toml` 없음** — 재현성 측면에서 가장 먼저 채울 항목
- `.env.example`에 `ANTHROPIC_API_KEY` 누락
- `build_serving_cache.py`를 자동 실행하는 스케줄러 설정 없음 (현재 수동 실행)
- 상장폐지 종목의 생존 편향 검증은 코드 레벨에서 별도로 하지 않았다

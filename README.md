# 테마주 과열 신호등

**개인투자자용 시장경보 사전 진단 + 거래 제약 내비게이터**

거래소가 내 종목에 시장경보를 붙이기 **전에**, 투자자가 먼저 자기 종목의 위치를 본다.
주가를 예측하지 않는다. 예측 대상은 **한국거래소의 공식 조치**다.

> 본 서비스는 주가 하락을 예측하지 않습니다. 한국거래소 시장경보 제도상 지정 가능성과 그에 따른 거래 제약을 안내합니다. **투자 권유가 아니니 투자 판단의 참고 자료로 활용해 주세요.**
> 모든 진단은 **전일 종가 기준**이며, 장중 실시간 데이터를 사용하지 않습니다.

DACON 2026 Finance AI Challenge(바이브코딩 해커톤) 출품작 프로토타입.

---

## 문제

개인투자자는 시장경보(투자주의 → 투자경고 → 투자위험)가 **이미 지정된 뒤에야** 알게 된다.
그 시점엔 증거금 100%, 신용 매수 금지, 경우에 따라 매매거래정지가 이미 걸려 있다.
지정 요건은 KRX 공식 페이지에 공개돼 있지만, 자기 종목이 그 요건의 **어디쯤 와 있는지**는 아무도 계산해 주지 않는다.

## 접근 — 2트랙 분리

> **규칙은 오늘을 판정하고, 모델은 내일을 예측한다.**

### 트랙 A — 규칙 엔진 (`backend/rules_engine.py`)

KRX 시장감시규정의 지정예고 요건을 `data/rules_krx.json`에 수치로 옮겨 두고, 종가 배열만으로 결정론적으로 계산한다. 예측이 아니라 **산수**다.

| 요건 | 창 | 임계 |
|---|---|---|
| 초단기급등 | 3일 | 종가 +100% |
| 단기급등 | 5일 | 종가 +60% |
| 중장기급등 | 15일 | 종가 +100% |
| 투자주의 반복지정 | 15일 | 주의 5일 이상 + 종가 +75% |

*(출처: KRX 시장경보제도 안내. 전체 정의와 투자위험 요건은 `data/rules_krx.json` 참조)*

여기서 한 걸음 더 나가 **역산**을 한다. "내일 몇 % 오르면 요건에 닿는가"를 대수적으로 풀어, 상한가 +30% 안에서 도달 가능한지까지 알려준다.

### 트랙 B — XGBoost 전이 확률 (`jobs/train_model.py`)

규칙은 오늘을 판정하지만 내일은 모른다. 그래서 실데이터로 **"앞으로 10영업일 안에 투자경고로 신규 지정될 확률"** 을 학습했다.

- **라벨**: KIND 투자유의안내에서 수집한 실제 지정 이력
- **피처**: 28개 (수익률·초과수익률·회전율·변동성·규칙 근접도·직전 경보 이력 등)
- **보정**: isotonic regression으로 확률 보정 후 SHAP 기여도를 **보정된 확률 공간의 %p**로 환산

**실측 성능** (테스트셋, `model/metrics.json`)

| | PR-AUC | ROC-AUC |
|---|---|---|
| **XGBoost (트랙 B)** | **0.4985** | 0.8745 |
| 규칙 근접도 단독 | 0.3026 | 0.7411 |
| 5일 수익률 단독 | 0.2299 | 0.6968 |
| 직전 경보 여부 단독 | 0.1238 | 0.6685 |

테스트셋 기저율 5.81%. "그거 if문이면 되잖아"에 대한 수치 답변이 규칙 단독 대비 **1.65배**다.

---

## 차별점

1. **역방향 진단** — 거래소가 사후 공표하는 게 아니라, 투자자가 자기 종목의 지정 요건 근접도를 먼저 본다.
2. **설명가능성 UI** — SHAP 기여도를 `"5일 수익률 62.3%가 지정 확률을 12.4%p 올렸어요"` 같은 소비자 문장으로 번역한다(`backend/shap_text.py`). 규칙 근접도는 SHAP이 아니라 **요건 원문 인용**으로 설명한다.
3. **진단 → 행동 연결** — 진단이 지정 시 거래 제약(증거금 100%, 신용 금지, 거래정지) 안내와 대비 체크리스트로 곧장 이어진다. 진단만 하고 끝나는 화면은 없다.
4. **What-if 시뮬레이션** — "내일 +15% 오르면?"을 넣으면 규칙 판정과 모델 확률이 **동시에** 갱신된다.

## 운영 비용 0원

유료 외부 API를 기본 경로에서 **한 번도 호출하지 않는다.**

- 대화형 안내(`/api/chat`)는 규정 JSON을 인용하는 **규칙 기반 Q&A**다.
- `ANTHROPIC_API_KEY`를 설정하면 LLM 경로가 켜지지만, 키가 없는 기본 경로에서는 호출 자체가 일어나지 않는다.
- 무거운 계산은 전부 야간 배치로 캐시에 넣어, 서빙은 parquet을 **읽기만** 한다.

제도 요건·거래 제약 수치는 전부 구조화 JSON(`data/rules_krx.json`, `data/krx_restrictions.json`)에서 나온다. 사실 정보를 LLM이 생성하게 두지 않는다.

---

## 화면

| 경로 | 화면 |
|---|---|
| `/` | 홈 — 종목 검색, 내 관심종목 진단 요약 |
| `/market` | 시장 목록 — 등급별 종목 보드 |
| `/stock/[code]` | 종목 상세 — 신호등·SHAP 설명·What-if·행동 가이드 |

## 아키텍처

```
[수집]  금융위 시세 오픈API ──> jobs/collect_prices.py ──> data/raw/prices_*.parquet
        KIND 투자유의안내   ──> jobs/collect_alerts.py ──> data/raw/alerts_*.csv

[가공]  jobs/build_features.py   그리드 → 수정주가 → 피처 28개 → 라벨(전방 10영업일)
                                 → data/features/*.parquet

[학습]  jobs/train_model.py      XGBoost(조기종료) → isotonic 보정 → SHAP
                                 → model/{xgb_model.json, isotonic.pkl, feature_list.json, metrics.json}

[배치]  jobs/build_serving_cache.py   전 종목 × 주요 날짜의 확률·등급·신호·SHAP 선계산
                                      → data/cache/*

[서빙]  backend/main.py (FastAPI :8000)   캐시를 메모리에 올려놓고 읽기만 한다
          ├ rules_engine.py  요건 근접도·역산·What-if (요청 시 실시간 계산)
          └ shap_text.py     SHAP 수치 → 한국어 문장

[화면]  frontend/ (Next.js 16 + React 19 + Tailwind 4)
```

**API** — `/api/search` `/api/diagnose/{issue_code}` `/api/whatif` `/api/guide/{stage}` `/api/board` `/api/stages` `/api/presets` `/api/watchlist` `/api/chat`
계약 명세는 [`docs/api-contract.md`](docs/api-contract.md).

---

## 실행 방법

### 0. 사전 준비

```bash
git clone <저장소 URL>
cd dacon_fin

python3 -m venv .venv                        # Python 3.12 기준
.venv/bin/pip install -r requirements.txt

cp .env.example .env                         # 공공데이터포털 키 입력
```

`.env`에 넣을 값:

| 변수 | 필수 | 용도 |
|---|---|---|
| `DATA_GO_KR_API_KEY` | 시세 수집 시 | 공공데이터포털 일반 인증키. `jobs/collect_prices.py`에서만 사용. Encoding/Decoding 어느 쪽을 넣어도 자동 정규화한다. |
| `ANTHROPIC_API_KEY` | 아니오 | 설정 시에만 `/api/chat`이 LLM 경로로 전환. 없으면 규칙 기반으로 동작한다. |

### 1. 데이터 파이프라인

시세 원본(약 125MB)과 학습·서빙 산출물은 저장소에 포함하지 않는다(`.gitignore`). 클론 후 아래 순서로 재생성한다. **전체 약 4분**(시세 수집 제외).

```bash
.venv/bin/python jobs/collect_prices.py        # 시세 — API 키 필요, 오래 걸림
.venv/bin/python jobs/collect_alerts.py        # 경보 이력 — 키 불필요
.venv/bin/python jobs/build_features.py        # → data/features/*.parquet
.venv/bin/python jobs/train_model.py           # → model/*
.venv/bin/python jobs/build_serving_cache.py   # → data/cache/*  (서빙에 필수)
```

학습된 모델(`model/xgb_model.json`, `isotonic.pkl`)은 저장소에 포함돼 있으므로, 시세만 확보하면 `build_serving_cache.py`부터 실행해도 된다.

### 2. 서버 실행

```bash
# 백엔드 (:8000)
.venv/bin/uvicorn backend.main:app --port 8000

# 프론트엔드 (:3000) — 별도 터미널
cd frontend && npm ci && npm run dev
```

`http://localhost:3000` 접속.

---

## 저장소 구조

```
backend/            FastAPI 서빙 — 규칙 엔진, SHAP 문장화, 검증 스크립트
jobs/               수집·가공·학습·배치 파이프라인
data/rules_krx.json          시장경보 지정 요건 (트랙 A의 유일한 사실 원천)
data/krx_restrictions.json   단계별 거래 제약 (행동 가이드의 유일한 사실 원천)
data/raw/alerts_*.csv        KIND 투자유의안내 지정 이력
model/                       학습된 모델·보정기·피처 목록·성능 지표
frontend/                    Next.js 화면
docs/api-contract.md         API 계약
challenge-spec.md            기능·데이터·아키텍처 스펙 (무엇을 만드는가)
CODEMAP.md                   코드 해설서 (어떻게 동작하는가)
```

## 데이터 출처

공개 데이터만 사용한다. 개인정보는 수집하지 않는다.

| 데이터 | 출처 |
|---|---|
| 시장경보 지정 이력 | [KIND 투자유의안내](https://kind.krx.co.kr) |
| 일별 시세·지수 | [금융위원회 주식시세정보·지수시세정보 오픈API](https://www.data.go.kr) (공공데이터포털) |
| 지정 요건·거래 제약 | [KRX 시장경보제도 안내](https://moc.krx.co.kr), [찾기쉬운 생활법령정보](https://easylaw.go.kr) |

계좌분석 기반 불건전요건은 비공개 데이터라 판정할 수 없으며, 이 점을 화면에 명시한다. MVP는 **가격 기반 요건만** 판정한다.

## 문서

- [`challenge-spec.md`](challenge-spec.md) — 기능·데이터·아키텍처·MVP 범위의 단일 기준 문서
- [`CODEMAP.md`](CODEMAP.md) — 코드 해설서. 무엇을 어떤 순서로 계산하는지 수식·코드 원문과 함께
- [`docs/api-contract.md`](docs/api-contract.md) — API 계약

---

## 면책

본 서비스는 한국거래소 시장경보 제도에 대한 정보 제공을 목적으로 하는 해커톤 프로토타입이며, 투자 권유가 아니니 투자 판단의 참고 자료로 활용해 주세요.
모든 진단은 전일 종가 기준이며 실제 거래소의 지정 여부와 다를 수 있습니다.
지정 요건·거래 제약의 최종 기준은 [한국거래소 공식 안내](https://moc.krx.co.kr)입니다.

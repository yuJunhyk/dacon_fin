# CODEMAP — 코드 해설서

이 문서의 목적은 **코드를 읽고 나서 남에게 한국어로 설명할 수 있게 되는 것**이다.
"어느 폴더에 무슨 파일이 있다"는 위치 안내가 아니라, **무엇을 어떤 순서로 계산하는가**를 수식·코드 원문과 함께 푼다.

- 인용한 코드는 전부 실제 파일 원문이다. `파일:줄번호`로 위치를 표기했다.
- 기능 스펙(무엇을 만드는가)의 기준 문서는 `challenge-spec.md`다. 이 문서는 **어떻게 동작하는가**만 다룬다.

| 절 | 내용 | 이런 사람이 먼저 |
|---|---|---|
| [0](#0-3분-설명-대본) | 3분 설명 대본 | 발표 직전이라면 여기만 |
| [1](#1-전체-흐름-한-장) | 전체 흐름 | 전부 |
| [2](#2-트랙-a--규칙-엔진) | 규칙 엔진 (트랙 A) | 제도·판정 로직 |
| [3](#3-트랙-b--학습-파이프라인) | 학습 파이프라인 (트랙 B) | 모델·데이터 |
| [4](#4-서빙--backendmainpy) | 서빙 | API |
| [5](#5-프론트엔드) | 프론트엔드 | 화면 |
| [6](#6-차별점--코드-대응표)~[9](#9-용어-사전) | 차별점·예상질문·함정·용어 | 심사 대비 |

---

## 0. 3분 설명 대본

> 이 서비스는 **거래소가 종목에 시장경보를 붙이기 전에, 투자자가 먼저 자기 종목의 위치를 보는** 서비스입니다. 주가를 예측하지 않습니다. 예측 대상은 **거래소의 공식 조치**입니다.
>
> 판정은 **두 트랙**으로 갈립니다.
>
> **트랙 A는 규칙 엔진**입니다. 한국거래소 시장감시규정의 지정예고 요건 4가지를 `data/rules_krx.json`에 수치로 옮겨 두고, `backend/rules_engine.py`가 종가 배열만으로 결정론적으로 계산합니다. 예를 들어 단기급등 요건은 "5일 전 대비 60% 상승"인데, 어떤 종목이 5일간 45% 올랐다면 근접도는 45/60 = 0.75, 즉 **요건의 75% 지점**입니다. 여기서 한 걸음 더 나가 **역산**을 합니다. "내일 몇 % 오르면 요건에 닿는가"를 대수적으로 풀어서, 상한가 +30% 안에서 가능한지까지 알려줍니다. 이건 예측이 아니라 산수라서 틀릴 수가 없습니다.
>
> **트랙 B는 XGBoost**입니다. 규칙은 오늘을 판정하지만 내일은 모릅니다. 그래서 5년치 실데이터로 **"앞으로 10영업일 안에 투자경고로 신규 지정될 확률"** 을 학습했습니다. 라벨은 KIND 공시에서 뽑은 실제 지정 이력이고, 피처는 28개입니다. 성능은 테스트셋 PR-AUC 0.4985인데, **규칙 근접도 하나만 쓴 베이스라인이 0.3026**입니다. "그거 if문이면 되잖아"라는 반문에 대한 수치 답변이 이겁니다.
>
> 확률만 던지면 아무도 안 믿습니다. 그래서 **SHAP**을 쓰되, 기여도를 로짓이 아니라 **보정된 확률 공간의 %p**로 환산합니다. "이 피처가 없었다면 확률이 몇 %였을까"를 실제로 다시 계산해서 차이를 냅니다. 그 수치를 `backend/shap_text.py`가 **"5일 수익률 62.3%가 지정 확률을 12.4%p 올렸어요"** 같은 소비자 문장으로 바꿉니다.
>
> 진단으로 끝내지 않습니다. **지정되면 무슨 일이 생기는지**(증거금 100%, 신용 매수 금지, 대용 불가, 2일 40% 급등 시 1일 매매거래정지)를 KRX 안내 원문 기준으로 이어서 보여주고, **What-if**로 "내일 +15%면?"을 시뮬레이션하면 규칙 판정과 모델 확률이 **동시에** 갱신됩니다.
>
> 마지막으로 **운영 비용이 0원**입니다. 유료 LLM API를 기본 경로에서 한 번도 호출하지 않습니다. 챗 답변은 규정 JSON을 인용하는 규칙 기반이고, 무거운 계산은 전부 야간 배치로 캐시에 넣어 둬서 서빙은 parquet을 읽기만 합니다.

---

## 1. 전체 흐름 한 장

```
[수집]  금융위 시세 오픈API ──> jobs/collect_prices.py ──> data/raw/prices_2020~2026.parquet
        KIND 투자유의안내   ──> jobs/collect_alerts.py ──> data/raw/alerts_{caution,warning,risk}.csv

[가공]  jobs/build_features.py
          그리드 구성 → 수정주가 → 피처 28개 → 경보 결합 → 라벨(전방 10영업일)
          → data/features/{train,valid,test,recent_2026}.parquet

[학습]  jobs/train_model.py
          XGBoost(조기종료) → isotonic 확률보정 → SHAP 전역중요도
          → model/{xgb_model.json, isotonic.pkl, feature_list.json, metrics.json}

[배치]  jobs/build_serving_cache.py   ★ 무거운 계산은 전부 여기서 끝낸다
          전 종목 × 주요 날짜에 대해 확률·등급·단계·신호·SHAP를 미리 계산
          → data/cache/{snapshots,shap,windows}.parquet + {presets,board,stats}.json

[서빙]  backend/main.py (FastAPI :8000)   ← 캐시를 메모리에 올려놓고 읽기만 한다
          ├ rules_engine.py (요건 근접도·역산·What-if)  ← 요청 시 실시간 계산
          └ shap_text.py    (SHAP 수치 → 한국어 문장)

[화면]  frontend (Next.js :3000)
          /api/* → next.config.ts rewrite → 127.0.0.1:8000
```

**규모**: `jobs/` 1,227줄 · `backend/` 881줄 · `frontend/src` 3,645줄. 원본 데이터 ~124MB, 피처 ~36MB, 서빙 캐시 ~11MB.

**이 그림에서 가장 자주 오해받는 지점**: `/api/diagnose`는 **모델을 실행하지 않는다.** 확률도 SHAP도 배치가 미리 계산해 둔 캐시 값을 읽는 것뿐이다. XGBoost가 실시간으로 도는 곳은 **`/api/whatif` 하나뿐**이다(`backend/main.py`에는 `shap` 임포트조차 없다).

**왜 이렇게 했나**: 데모 중 외부 API가 죽어도, 심지어 인터넷이 끊겨도 화면이 돌아간다. 응답도 빠르다.

**제도 수치는 JSON 두 개에만 있다.** `rules_engine.py`에도 프론트에도 임계값을 적지 않는다. 규정이 개정되면 JSON만 고친다.

---

## 2. 트랙 A — 규칙 엔진

**파일**: `backend/rules_engine.py` (178줄) · 수치 출처: `data/rules_krx.json`, `data/krx_restrictions.json`

pandas를 쓰지 않는 순수 함수 모듈이다. 입력은 **종가 리스트**와 경보 상태 플래그뿐이고, 임계값은 전부 JSON에서 읽는다.

```python
# backend/rules_engine.py:11-17
BASE_DIR = Path(__file__).resolve().parent.parent
RULES = json.loads((BASE_DIR / "data" / "rules_krx.json").read_text(encoding="utf-8"))
RESTRICTIONS = json.loads(
    (BASE_DIR / "data" / "krx_restrictions.json").read_text(encoding="utf-8")
)

PRICE_LIMIT_PCT = 30.0  # 국내 주식 가격제한폭(상·하한가)
```

### 2.1 지정예고 요건 4가지

| rule_id | 이름 | 윈도우 | 임계값 | 추가 조건 |
|---|---|---|---|---|
| `ultra_short_surge` | 초단기급등 | 3일 | +100% | — |
| `short_surge` | 단기급등 | 5일 | +60% | — |
| `mid_long_surge` | 중장기급등 | 15일 | +100% | — |
| `repeated_caution` | 투자주의 반복지정 | 15일 | +75% | 15일 중 투자주의 **5회 이상** |

투자경고 **지정**은 지정예고 후 **10영업일 이내**에 ① 요건 재충족 ② 15일 중 최고가 ③ 지수 상승률의 5배(중장기급등은 3배)를 모두 만족해야 한다.
투자위험은 투자경고 상태에서 3일 +45% / 5일 +60% / 15일 +100% 중 하나 + 신고가 + 지수 배수.

`rules_krx.json`은 **판정하지 않는 것**도 스스로 명시한다(`out_of_scope_mvp`): 계좌분석 기반 불건전요건, 초장기상승 유형, ELW·ETF·코넥스·디지털증권. 이 서비스는 **가격 기반 요건만** 판정한다.

### 2.2 근접도 — "요건까지 몇 % 왔나"

```python
# backend/rules_engine.py:27-58
def rule_proximity(closes: list[float], caution_cnt_15d: float = 0.0) -> list[dict]:
    """지정예고 요건 4유형의 근접도와 '내일 필요 등락률' 역산."""
    out = []
    for rule in RULES["warning_alert_rules"]:
        w = rule["window_days"]
        thr = rule["close_return_threshold_pct"]
        ret = _ret_pct(closes, w)
        item = {
            ...
            "current_ret_pct": None if ret is None else round(ret, 2),
            "ratio": None if ret is None else round(max(ret, 0.0) / thr, 4),
            ...
        }
        # 내일(t+1) 기준 w일 전 종가 = closes[-w] → 필요 종가 역산
        if len(closes) >= w + 1 and closes[-1] > 0:
            ref = closes[-w]
            required = (ref * (1 + thr / 100) / closes[-1] - 1) * 100
            item["required_next_day_pct"] = round(required, 2)
            item["feasible_in_one_day"] = required <= PRICE_LIMIT_PCT
        if rule["id"] == "repeated_caution":
            need = rule["caution_designations_min"]
            ...
            # 반복지정 유형은 (주의 횟수, 수익률) 둘 다 필요 → 근접도는 둘 중 병목
            if item["ratio"] is not None:
                item["ratio"] = round(min(item["ratio"], caution_cnt_15d / need), 4)
        out.append(item)
    return out
```

```
                 max(현재 w일 수익률, 0)
        ratio = ─────────────────────────
                        임계값
```

- `1.0`이면 요건 충족. `0.75`면 요건의 75% 지점.
- **음수는 0으로 클립**한다. 요건에서 얼마나 멀어졌는지는 사용자에게 의미가 없다.
- **반복지정만 예외**: 수익률과 주의 횟수가 **둘 다** 필요하므로 `min(수익률 비율, 주의횟수/5)` — **둘 중 병목**을 근접도로 삼는다. 15일 수익률이 요건을 넘겨도 주의 지정이 1회뿐이면 근접도는 1/5 = 0.2다.

### 2.3 역산 — "내일 몇 % 오르면 걸리나" (이 서비스의 핵심 산수)

말로 설명할 때 가장 잘 먹히는 부분이다. 유도를 그대로 따라가면 된다.

내일의 새 종가를 `x`라 하자. 리스트에 원소 하나를 append하면 음수 인덱스가 한 칸씩 밀리므로, **내일 시점에서 본 w일 전 종가**는 오늘 시점의 `closes[-w]`가 된다. 이 값을 `P_ref`, 오늘 종가를 `P_0`라 하자.

```
요건 충족 조건:   x / P_ref - 1  ≥  thr/100

필요 종가:        x_req = P_ref × (1 + thr/100)

오늘 대비 등락률:  required = ( x_req / P_0 - 1 ) × 100
                          = ( P_ref × (1 + thr/100) / P_0 - 1 ) × 100
```

코드(`rules_engine.py:46-47`)가 정확히 이 식이다. 마지막으로 `required ≤ 30.0`(상한가)이면 **하루 만에 도달 가능**으로 표시한다.

> 화면 문구 "내일 +12.4% 오르면 충족"은 여기서 나온다. **예측이 아니라 방정식의 해다.**

### 2.4 단계·신호 판정

```python
# backend/rules_engine.py:70-89
def resolve_stage(in_warning, in_risk, alert_active, caution_cnt_15d) -> str:
    if in_risk:              return "risk"
    if in_warning:           return "warning"
    if alert_active:         return "warning_alert"
    if caution_cnt_15d >= 1: return "caution"
    return "normal"

def resolve_signal(stage, proximity_max) -> str:
    if stage in ("warning", "risk"):                     return "red"
    if stage == "warning_alert" or proximity_max >= 0.5: return "yellow"
    return "blue"
```

- 단계는 **무거운 것부터** 확인하는 5단 우선순위다. 입력 플래그는 배치가 경보 이력 CSV로 계산해 캐시에 넣어 둔 값이다.
- 신호등은 3색. **노란불 기준이 근접도 0.5** — 요건의 절반을 넘으면 경고한다.
- `prox_max()`(61-67줄)는 `repeated_caution`을 **제외**하고 최대값을 구한다. 반복지정은 횟수 조건에 묶여 있어 가격만으로 비교하면 왜곡되기 때문이다.

### 2.5 What-if — 하루씩 굴리는 상태기계

```python
# backend/rules_engine.py:116-153 (발췌)
for i, pct in enumerate(scenario_pcts, start=1):
    sim.append(sim[-1] * (1 + pct / 100))
    prox = rule_proximity(sim, caution_cnt_15d)
    hits = [p["rule_id"] for p in prox if p["ratio"] is not None and p["ratio"] >= 1.0]
    alert_triggered = bool(hits) and cur_stage in ("normal", "caution")
    ...
    if alert_triggered:
        cur_stage = "warning_alert"
        alert_age = 0
    elif cur_stage == "warning_alert" and alert_age is not None:
        alert_age += 1

    if cur_stage == "warning_alert" and alert_age is not None and alert_age <= within:
        if bool(hits) and _is_15d_high(sim):
            designation_triggered = True
            cur_stage = "warning"
    elif cur_stage == "warning":
        risk_hits = [r["id"] for r in risk_rules
                     if (ret := _ret_pct(sim, r["window_days"])) is not None
                     and ret >= r["close_return_threshold_pct"]]
        if risk_hits and _is_15d_high(sim):
            risk_triggered = True
            cur_stage = "risk"
        ret2 = _ret_pct(sim, halt_thr["cumulative_days"])
        if ret2 is not None and ret2 >= halt_thr["return_threshold_pct"]:
            halt_triggered = True  # 경고 지정 중 2일 누적 상승 → 1일 매매거래정지
```

시나리오 등락률을 하루씩 종가에 곱하며 **매일 요건을 다시 계산**한다. 상태 전이는 `normal/caution → warning_alert → warning → risk` 사다리를 따르고, 거래정지는 상태 전이가 아니라 **그날의 별도 플래그**다.

가정은 숨기지 않고 응답에 실어 보낸다(`assumptions`, 173-177줄): 지수 보합 가정, 반복지정 횟수 현재값 유지, 거래량 계열 유지. **화면에도 그대로 표시된다.**

---

## 3. 트랙 B — 학습 파이프라인

### 3.1 수집

| 스크립트 | 입력 | 출력 | 특징 |
|---|---|---|---|
| `jobs/collect_prices.py` (205줄) | 금융위 오픈API | `data/raw/prices_{2020..2026}.parquet`, `index_daily.parquet` | 영업일당 1콜 × 6년. **연도별 체크포인트**로 중단 후 재개 가능 |
| `jobs/collect_alerts.py` (163줄) | KIND 투자유의안내 (EUC-KR HTML) | `alerts_{caution,warning,risk}.csv` | KIND가 조회기간을 3년으로 제한 → 연 단위 분할. **인증키 불필요** |

두 스크립트 모두 **조용한 실패를 막는 장치**를 넣었다. `collect_alerts.py`는 응답 테이블의 컬럼 스키마를 하드코딩해 두고 다르면 즉시 예외를 던진다 — KIND 페이지 구조가 바뀌면 잘못된 데이터를 쌓지 않고 멈춘다. 수집 후에는 2025년 지정 건수를 사전 실측치와 대조한다.

> **주의**: `alerts_caution.csv`에는 "투자주의 지정"과 "**투자경고 지정예고**"가 `alert_type` 컬럼으로 섞여 들어온다. 파일명만 보면 투자주의 전용 같지만 아니고, 트랙 B 라벨의 원천이 이 안에 있다.

### 3.2 수정주가 — 무상증자를 폭락으로 오인하지 않기

```python
# jobs/build_features.py:106-122
def add_adjusted_close(df: pd.DataFrame) -> pd.DataFrame:
    """수정주가 재구성 — 무상증자·액면분할 등 권리락을 수익률 계산에서 제거."""
    g = df.groupby("issue_code", sort=False)
    prev = g["close"].shift(1)
    expected = prev * (1 + df["change_pct"].fillna(0) / 100)
    factor = (df["close"] / expected).replace([np.inf, -np.inf], np.nan).fillna(1.0)
    factor = factor.where((factor - 1).abs() > ADJUSTMENT_DETECT_THRESHOLD, 1.0)
    cum = factor.groupby(df["issue_code"], sort=False).cumprod()
    total = cum.groupby(df["issue_code"], sort=False).transform("last")
    df["adj_close"] = df["close"] * total / cum  # 마지막 종가에 정박, 과거만 소급 조정
    return df
```

**원리**: API가 주는 등락률은 조정 기준가 기준이다. 그래서 `전일종가 × (1+등락률)`로 계산한 **기대 종가**와 실제 종가가 5% 넘게 어긋나는 날이 곧 권리변동 이벤트다. 그 비율(`factor`)을 누적곱해 과거를 소급 조정한다.

이걸 안 하면 무상증자 하루가 **−57% 폭락**으로 잡혀 규칙도 모델도 오염된다. KRX의 지정 요건 판정 자체가 조정 기준가 기반이므로 규칙 재현에도 이 값이 맞다.

**단, 이 방식은 마지막 날 종가에 정박한다** — 4.5절의 `rescale_to_actual()`이 그 부작용을 처리한다.

### 3.3 피처 28개

`model/feature_list.json`에 저장되며, 학습과 서빙이 **같은 순서**로 쓴다(순서가 어긋나면 추론이 조용히 틀린다).

```python
# jobs/build_features.py:127-138
for n in [1, 3, 5, 15, 60]:
    df[f"ret_{n}d"] = (df["adj_close"] / g["adj_close"].shift(n) - 1) * 100

# 규칙 근접도 = 현재 수익률 / 요건 임계값 (rules_krx.json 기준)
thr = {r["id"]: r["close_return_threshold_pct"] for r in RULES["warning_alert_rules"]}
df["prox_ultra_short"] = df["ret_3d"] / thr["ultra_short_surge"]
df["prox_short"]       = df["ret_5d"] / thr["short_surge"]
df["prox_mid_long"]    = df["ret_15d"] / thr["mid_long_surge"]
df["prox_repeat"]      = df["ret_15d"] / thr["repeated_caution"]
df["prox_max"] = df[["prox_ultra_short", "prox_short", "prox_mid_long"]].max(axis=1)
```

| 묶음 | 피처 | 계산 |
|---|---|---|
| 모멘텀 (5) | `ret_1d/3d/5d/15d/60d` | `(adj_close / adj_close.shift(n) - 1) × 100` |
| **규칙 근접도 (5)** | `prox_ultra_short/short/mid_long/repeat/max` | 수익률 ÷ 요건 임계값 |
| 변동성·유동성 (4) | `vol_20d` | `ret_1d`의 20일 표준편차 |
| | `turnover` | `volume / listed_shares` |
| | `turnover_z60`, `value_z60` | 60일 이동평균·표준편차로 z-정규화 |
| 상대강도 (3) | `excess_5d`, `excess_15d` | 개별 수익률 − 지수 수익률 |
| | `index_ret_5d` | 지수 5일 수익률 |
| 과열 패턴 (3) | `consec_up_days` | 연속 상승일 (하락일에 블록 리셋) |
| | `limit_up_cnt_15d` | `ret_1d ≥ 29.5`(상한가) 15일 롤링합 |
| | `is_15d_high` | 15일 롤링 최고가 도달 여부 (**지정 요건 조항 그 자체**) |
| 규모 (3) | `mcap_pctile` | 같은 날짜 내 시가총액 백분위 |
| | `log_mcap`, `is_kosdaq` | |
| **경보 이력 (5)** | `caution_cnt_15d/90d` | 투자주의 지정 롤링 횟수 |
| | `warning_cnt_252d` | 투자경고 신규지정 252영업일(약 1년) 횟수 |
| | `days_since_alert` | 마지막 지정예고 후 경과 영업일 (없으면 999) |
| | `alert_active` | 예고 후 10영업일 이내인지 |

**설계 의도**: `prox_*` 5개는 **규칙 요건 자체를 모델의 입력 신호로 넣은 것**이다. 두 트랙이 완전히 분리된 게 아니라, 규칙이 모델의 피처가 된다. 실제로 SHAP 전역 중요도 1위가 `prox_max`(0.578)로 압도적이다.

### 3.4 라벨 — "앞으로 10영업일 안에 신규 지정되는가"

```python
# jobs/build_features.py:275-285
def add_label(df: pd.DataFrame) -> pd.DataFrame:
    """t+1 ~ t+H 영업일 내 투자경고 신규 지정 여부 (누적합 차분으로 전방 윈도우 계산)."""
    df["_csum"] = df.groupby("issue_code", sort=False)["warning_start"].cumsum()
    fwd = df.groupby("issue_code", sort=False)["_csum"].shift(-LABEL_HORIZON_TD)
    last = df.groupby("issue_code", sort=False)["_csum"].transform("max")
    df["label"] = ((fwd.fillna(last) - df["_csum"]) > 0).astype(int)
    # 데이터 끝 10영업일은 라벨 미확정(검열) → 학습·평가에서 제외 표시
    df["label_censored"] = (
        df.groupby("issue_code", sort=False)["_csum"].shift(-LABEL_HORIZON_TD).isna()
    )
    return df.drop(columns=["_csum"])
```

**누적합 차분 기법**: 지정 시작일에 1이 서는 플래그의 누적합을 만들고, **10행 앞의 누적합에서 현재 누적합을 빼서 0보다 크면** 그 사이에 지정이 있었다는 뜻이다. `for` 루프 없이 전 종목을 벡터 연산으로 처리한다.

**검열(censoring)**: 데이터 마지막 10영업일은 "아직 지정 안 됨"이 아니라 **"알 수 없음"** 이다. 이걸 0으로 두면 음성 라벨이 오염되므로 `label_censored=True`로 표시해 학습·평가에서 뺀다.

### 3.5 유니버스 — 왜 전 종목을 학습하지 않나

```python
# jobs/build_features.py:304-313
universe = (
    (
        (df["caution_cnt_15d"] >= 1)
        | (df["alert_active"] == 1)
        | (df["prox_max"] >= PROXIMITY_UNIVERSE_MIN)
    )
    & ~df["in_warning"]
    & (df["date"] >= "20210101")
)
data = df[universe].copy()
```

**"이미 관심권에 든 종목"만 학습 대상**이다 — 최근 15일 내 투자주의 이력이 있거나, 지정예고가 활성이거나, 근접도가 0.30을 넘은 종목.

- 전 종목·전일자를 다 쓰면 양성 비율이 극단적으로 낮아져 학습이 불안정하다.
- `~in_warning`: **이미 투자경고 중인 종목은 제외**한다. 라벨이 "신규 지정"이므로 이미 지정된 상태는 정의상 대상이 아니다.

결과: train 133,411행 / valid 19,778행 / test 19,025행 / recent_2026 46,293행.

### 3.6 누수 방지 3중 장치

시계열 모델에서 가장 흔한 반칙이 미래 정보 유입이다. 세 겹으로 막았다.

```python
# jobs/build_features.py:325-339
def cut(start: str, end: str, embargo: bool) -> pd.DataFrame:
    part = data[
        (data["date"] >= start) & (data["date"] <= end) & ~data["label_censored"]
    ]
    if embargo:
        cutoff = np.sort(part["di"].unique())
        if len(cutoff) > EMBARGO_TD:
            part = part[part["di"] <= cutoff[-EMBARGO_TD - 1]]
    return part

splits = {
    "train":       cut("20210101", "20241231", embargo=True),
    "valid":       cut("20250101", "20250630", embargo=True),
    "test":        cut("20250701", "20251231", embargo=False),
    "recent_2026": data[data["date"] >= "20260101"],
}
```

1. **시간 분할** — 무작위 분할이 아니라 시간순. 학습 2021~2024 / 검증 2025 상반기 / 테스트 2025 하반기 / 2026은 데모용.
2. **엠바고** — 각 구간 끝 **10영업일을 잘라낸다.** 라벨이 앞으로 10일을 보기 때문에, 자르지 않으면 학습셋 마지막 날의 라벨이 검증 구간의 사건을 담게 된다.
3. **검열 제외** — `label_censored` 행 제거.

여기에 더해 **isotonic 보정기는 검증셋으로만 적합**하고 테스트에는 적용만 한다(3.7절).

### 3.7 학습과 확률 보정

```python
# jobs/train_model.py:66-89
model = xgb.XGBClassifier(
    n_estimators=1000, learning_rate=0.05, max_depth=5, min_child_weight=5,
    subsample=0.8, colsample_bytree=0.8, reg_lambda=2.0,
    objective="binary:logistic", eval_metric="aucpr",
    early_stopping_rounds=50, tree_method="hist", random_state=42,
)
model.fit(X_train, y_train, eval_set=[(X_valid, y_valid)], verbose=False)
print(f"조기종료: best_iteration={model.best_iteration}")

raw_valid = model.predict_proba(X_valid)[:, 1]
raw_test = model.predict_proba(X_test)[:, 1]

# 확률 보정 (검증 세트로 적합 → 테스트에 적용)
iso = IsotonicRegression(out_of_bounds="clip")
iso.fit(raw_valid, y_valid)
cal_test = iso.predict(raw_test)
```

**클래스 불균형(양성 4~6%) 대응**: `scale_pos_weight` 같은 재가중을 쓰지 않는다. 대신 ① 조기종료 지표를 **`aucpr`(PR-AUC)** 로 잡고 — 불균형에서 ROC-AUC보다 정직하다 — ② 학습 후 isotonic으로 확률을 보정한다. `max_depth=5`, `min_child_weight=5`, `reg_lambda=2.0`은 희소한 양성에 과적합하지 않기 위한 제약이고, 1000 라운드 중 **71회**에서 조기종료됐다.

**isotonic이 왜 필요한가** (설명할 때 중요): XGBoost의 원시 출력은 **순위를 잘 매기지만 "0.3"이 정말 30% 빈도로 일어난다는 보장이 없다.** 우리는 화면에 확률을 숫자로 띄우므로 실제 빈도와 맞아야 한다. 검증셋에서 "예측 확률 → 실제 발생률"의 단조 증가 함수를 학습해 교정한다. 보정 품질은 Brier score 0.0396.

### 3.8 성능 — "그거 if문이면 되잖아"에 대한 답

```python
# jobs/train_model.py:100-105
# "그거 if문이면 되잖아" 방어: 규칙 단독 점수와의 비교
"baselines_test": {
    "rule_proximity_only": evaluate(y_test, X_test["prox_max"].fillna(-1)),
    "ret_5d_only": evaluate(y_test, X_test["ret_5d"].fillna(-999)),
    "alert_active_only": evaluate(y_test, X_test["alert_active"]),
},
```

`model/metrics.json` 실측 (테스트 = 2025년 하반기, 학습에 쓰지 않은 구간, 양성률 5.81%):

| | PR-AUC | ROC-AUC |
|---|---|---|
| **XGBoost** | **0.4985** | 0.8745 |
| 규칙 근접도(`prox_max`) 단독 | 0.3026 | |
| 5일 수익률 단독 | 0.2299 | |
| 지정예고 활성 여부 단독 | 0.1238 | |

규칙 단독 대비 **+0.196 (상대 +65%)**. 등급 컷 성능은 `high`(확률 ≥ 0.30) 정밀도 **56.6%** · 재현율 37.4% · 커버리지 3.9% / `elevated`(≥ 0.10) 정밀도 37.5% · 재현율 58.7%.

> 화면의 "높음 등급 100개 중 57개가 실제 지정" 문구가 이 정밀도에서 나온다. `backend/main.py:79-89`가 `metrics.json`을 읽어 문자열을 만든다 — **숫자를 하드코딩하지 않았다.** 재학습하면 문구가 따라 바뀐다.

SHAP 전역 중요도 상위: `prox_max`(0.578) ≫ `days_since_alert`(0.325) > `ret_1d`(0.180) > `excess_15d`(0.170) > `turnover`(0.163).
**해석**: 규칙 근접도가 가장 강한 신호지만, 모델이 베이스라인을 크게 앞서는 건 **타이밍(예고 후 경과일)·상대강도·유동성의 상호작용**을 학습했기 때문이다.

### 3.9 SHAP → %p → 한국어 문장

가장 자주 질문받는 부분이다. **SHAP 원값을 그대로 보여주지 않는다.**

```python
# jobs/build_serving_cache.py:255-274
# SHAP 상위 5 — 보정확률 공간의 기여(%p)로 변환
sv = explainer.shap_values(X)
p_full = iso.predict(sigmoid(margin))
order = np.argsort(-np.abs(sv), axis=1)[:, :5]
rows = []
...
for i in range(len(cross)):
    for rank, j in enumerate(order[i]):
        p_wo = iso.predict(sigmoid(np.array([margin[i] - sv[i, j]])))[0]
        rows.append((as_of, codes[i], rank, features[j],
                     float(Xv[i, j]) if np.isfinite(Xv[i, j]) else None,
                     round(float((p_full[i] - p_wo) * 100), 2)))
```

**논리 3단계**:
1. TreeExplainer의 SHAP 값은 **로짓(margin) 공간에서 가산적**이다. 로짓 0.4는 사용자에게 아무 의미가 없다.
2. 그래서 해당 피처의 기여도를 margin에서 **빼고**(`margin[i] - sv[i, j]`), 다시 sigmoid → isotonic을 태워 **"그 피처가 없었다면의 확률"**(`p_wo`)을 구한다.
3. `(p_full - p_wo) × 100` = **반사실적 %p 기여도**.

이 수치를 `backend/shap_text.py`가 문장으로 바꾼다. 피처 유형별로 서술 방식이 다르다:

| 피처 유형 | 문장 형태 |
|---|---|
| `prox_*` | "…가 **요건의 75% 수준까지 도달**한 점이 지정 확률을 12.4%p 올렸어요" |
| `ret_*`, `excess_*` | "5일 수익률 **+62.3%**가 지정 확률을 …" |
| `turnover_z60` | "거래가 평소보다 **2.1 표준편차 높은** 점이 …" |
| `days_since_alert` | 999 이상이면 "최근 지정예고 이력이 없다는 점", 아니면 "지정예고 후 **3영업일째**라는 점" |
| `is_15d_high` | "15일 신고가라는 점" / "15일 신고가가 아니라는 점" |
| `mcap_pctile` | "시가총액이 전체 **상위 12%** 수준이라는 점" |

방향은 `delta_pp ≥ 0`이면 "올렸어요", 아니면 "내렸어요". 이름 매핑(`FEATURE_NAMES_KO`)이 28개 피처 전부를 커버한다.

---

## 4. 서빙 — `backend/main.py`

### 4.1 기동 시 한 번만 로드

모듈 임포트 시점(=서버 기동)에 캐시와 모델을 메모리에 올린다. 요청마다 다시 읽지 않는다.

| 전역 | 내용 | 규모 |
|---|---|---|
| `SNAPSHOTS` (`snapshots.parquet`) | 날짜 × 종목의 확률·등급·단계·신호 + 피처 28개 | 8,297행 × 39열 |
| `SHAP` (`shap.parquet`) | 날짜 × 종목 × rank 0~4 | 41,485행 × 6열 |
| `WINDOWS` (`windows.parquet`) | 날짜별 직전 70영업일 종가 시계열 | 581,698행 × 6열 |
| `BOARD` / `PRESETS` / `STATS` / `METRICS` | 보드·프리셋·과거통계·성능지표 | JSON |
| `BOOSTER` / `ISO` | XGBoost + 보정기 — **`/api/whatif` 전용** | |
| `SEARCH_POOL` | 최신 날짜 스냅샷만 뽑아 둔 검색용 뷰 | |

### 4.2 엔드포인트 9개

| 메서드 · 경로 | 하는 일 | 실시간 계산 |
|---|---|---|
| `GET /api/presets` | 데모용 프리셋 3종 | 없음 |
| `GET /api/search?q=` | 종목 검색 (숫자면 코드 전방일치, 아니면 이름 부분일치, 상위 10) | 없음 |
| `GET /api/watchlist?codes=` | 관심종목 일괄 조회 (최대 20) — **서버는 목록을 저장하지 않는다** | 없음 |
| `GET /api/stages` | 5단계 사다리 + 제약 원문 + 과거 통계 | JSON 조립 |
| `GET /api/board?as_of=` | 오늘의 경보 보드 + 근접도 상위 20 | 없음 |
| `GET /api/diagnose/{code}` | **진단 (핵심)** | 규칙 근접도만 |
| `POST /api/whatif` | **시뮬레이션 (핵심)** | 규칙 + **모델** |
| `GET /api/guide/{stage}` | 단계별 거래 제약 원문 | 없음 |
| `POST /api/chat` | 규칙 기반 Q&A | 키워드 매칭 |

### 4.3 `/api/diagnose` 해부 — 요청 하나에 벌어지는 일

1. `resolve_as_of(as_of)` — `"latest"`면 최신 날짜로 치환
2. `get_row(issue_code, key)` — `SNAPSHOTS`에서 (날짜, 종목) 행 조회. 없으면 404
3. `get_closes(...)` — `WINDOWS`에서 수정주가 시계열을 뽑고 **`rescale_to_actual()`로 그날 실제 종가에 재정박**(4.5절)
4. **`rules_engine.rule_proximity(closes, caution_cnt_15d)`** — 요건 4개의 근접도·역산을 **여기서 실시간 계산**
5. `SHAP` 캐시에서 `rank` 상위 5개를 꺼내 `shap_text.sentence()`로 문장화 → **응답에는 상위 3개만** 실음
6. 최근 60거래일 종가도 동일하게 재정박해 차트 데이터로
7. 응답 조립 — `stage`·`signal`·`prob`·`grade`는 **캐시 컬럼 그대로**, `grade_meaning`/`grade_detail`은 기동 시 `metrics.json`으로 만든 문자열

**즉 실시간 계산은 4단계(규칙 근접도)뿐이고, 나머지는 조회와 조립이다.**

### 4.4 `/api/whatif` 해부 — 두 트랙이 동시에 도는 유일한 곳

```python
# backend/main.py:336-379 (발췌)
@app.post("/api/whatif")
def whatif(req: WhatifRequest):
    key = resolve_as_of(req.as_of)
    row = get_row(req.issue_code, key)
    closes = get_closes(req.issue_code, key)
    result = rules_engine.whatif(                      # ← 트랙 A
        closes, req.scenario,
        caution_cnt_15d=float(row["caution_cnt_15d"]),
        stage=row["stage"],
        days_since_alert=float(row["days_since_alert"]),
    )

    # 트랙 B 근사 재추론: 가격 파생 피처만 시뮬 값으로 교체, 거래량 계열은 유지(가정 명시)
    x = row[FEATURES].astype(float).copy()
    n = len(req.scenario)
    sim_closes = list(closes)
    for p in req.scenario:
        sim_closes.append(sim_closes[-1] * (1 + p / 100))
    for w, col in [(1, "ret_1d"), (3, "ret_3d"), (5, "ret_5d"),
                   (15, "ret_15d"), (60, "ret_60d")]:
        if len(sim_closes) > w:
            x[col] = (sim_closes[-1] / sim_closes[-1 - w] - 1) * 100
    ...
    x["prox_max"] = max(x["prox_ultra_short"], x["prox_short"], x["prox_mid_long"])
    x["is_15d_high"] = 1 if sim_closes[-1] >= max(sim_closes[-15:]) else 0
    x["days_since_alert"] = min(x["days_since_alert"] + n, 999)
    margin = BOOSTER.predict(
        xgb.DMatrix(x.to_frame().T[FEATURES], feature_names=FEATURES),
        output_margin=True,
    )
    prob_after = float(ISO.predict(1 / (1 + np.exp(-margin)))[0])
```

**"근사(approximate)"라고 부르는 이유**: 시나리오로 바꿀 수 있는 건 **가격에서 파생되는 피처뿐**이다. 거래량·회전율·시가총액 백분위는 미래 값을 알 수 없으니 현재 값을 유지한다. 이 가정을 숨기지 않고 `assumptions`로 응답에 실어 화면에 표시한다.

**여기가 차별점 ④(What-if)의 구현 지점**이다. 규칙 판정(며칠째에 어떤 조치가 발동하는지)과 모델 확률 변화가 **한 번의 요청으로 같이 나온다.**

### 4.5 `rescale_to_actual()` — 과거를 조회하면 가격이 10배가 되던 문제

```python
# backend/main.py:108-123
def rescale_to_actual(adj: list[float], actual_close) -> list[float]:
    if not adj:
        return adj
    last = adj[-1]
    if pd.isna(last) or last <= 0 or pd.isna(actual_close) or float(actual_close) <= 0:
        return adj
    factor = float(actual_close) / float(last)
    return [c * factor for c in adj]
```

- **증상**: 종목 900100을 2026-04-15 기준으로 진단하면 히어로 종가는 474원인데 차트는 4,739원이었다.
- **원인**: `adj_close`는 **데이터 마지막 날에 정박**해 과거를 소급 조정한다(3.2절). 이 종목은 2026-06-23에 10:1 병합을 했다. 4월을 조회하면 **6월 이후의 권리변동까지 반영된 스케일**이 나온다.
- **해결**: 시계열 전체에 `factor = 그날 실제 종가 / 시계열 마지막 값`을 곱해 되돌린다.
- **왜 판정이 안 깨지나**: 근접도·수익률·역산은 전부 **비율**이라 상수배에 불변이다. 실제로 수정 후 표본 40종목에서 불일치 0건(수정 전 261/2771 = 9.4%), 판정값(확률·등급·근접도)은 전부 동일했다.

### 4.6 챗 — LLM 없이 답하기

```
질문 문자열 키워드 매칭 (먼저 걸리는 하나만 적용)
├ "신용/미수/증거금/대용"      → 현재 단계의 해당 제약만 인용
├ "해제/언제 풀/풀려/언제까지" → 해제 요건 + 재지정 제한(60영업일)
├ "정지/거래 못/매매 못"       → 매매거래정지 발동 조건
├ "요건/기준/왜 지정/어떻게"   → 지정예고 요건 4개 전부 + 지정 조건
└ (미매칭)                     → 현재 단계 제약 전체
                    ↓
        모든 답변 끝에 면책 문구 부착
```

전부 `krx_restrictions.json` / `rules_krx.json` **원문 인용**이다. 지어내지 않으므로 틀릴 수 없다.

`ANTHROPIC_API_KEY` 환경변수가 있으면 Claude 경로가 켜지지만 — 규정 JSON 전체를 system 프롬프트에 넣고 "JSON에 없는 수치는 답하지 말라"고 지시, 실패 시 규칙 답변으로 폴백 — **키가 없는 기본 경로에서는 절대 호출되지 않는다.** 이것이 비용 0 원칙의 구현이다.

`backend/verify_rules.py`(106줄)는 별도 검증 스크립트다. 2025년 이후 실제 지정예고 공시를 규칙 엔진이 얼마나 재현하는지 **재현율**을 측정한다. 계좌 기반 불건전요건은 원리적으로 재현 불가이므로 100% 미만이 정상이라고 스크립트가 스스로 명시한다. 서빙에서 호출되지 않는다.

---

## 5. 프론트엔드

**스택**: Next.js 16 App Router + TypeScript + Tailwind CSS v4(CSS-first, `tailwind.config` 파일 없음) + recharts
**주의**: 이 버전 Next.js는 기존 문서와 다른 부분이 있다(`params`가 Promise, 자동 생성 타입 `PageProps<>`). `frontend/AGENTS.md`가 경고하고 있다.

### 5.1 렌더링 구조 — 서버 컴포넌트는 3개뿐, 전부 껍데기

| 파일 | 유형 | 역할 |
|---|---|---|
| `app/layout.tsx` (43줄) | 서버 | 테마 깜빡임 방지 스크립트 주입 → `AppShell`에 위임 |
| `app/market/page.tsx` (9줄) | 서버 | `<MarketBoard/>` 렌더만 |
| `app/stock/[code]/page.tsx` (10줄) | 서버 | `params`/`searchParams`를 await로 풀어 전달 |
| 그 외 전부 | `"use client"` | |

**이 프로젝트에는 서버에서 데이터를 fetch하는 코드가 하나도 없다.** 모든 API 호출은 브라우저에서 `useEffect`로 일어난다. "App Router니까 서버에서 fetch하겠지"라는 가정은 여기선 틀리다.

```ts
// frontend/next.config.ts:6-13
async rewrites() {
  return [
    {
      source: "/api/:path*",
      // localhost는 Node에서 IPv6(::1)로 해석될 수 있어 IPv4로 고정 (uvicorn은 127.0.0.1 바인딩)
      destination: "http://127.0.0.1:8000/api/:path*",
    },
  ];
}
```

브라우저는 `/api/...` 상대경로만 부르고 Next 서버가 FastAPI로 프록시한다 — **CORS 설정이 필요 없다.** `localhost` 대신 `127.0.0.1`을 쓰는 이유는 Node에서 `localhost`가 IPv6(`::1`)로 풀려 연결이 실패하기 때문이다.

**전 화면 공통 3단 상태 패턴**: `useState<T|null>(null)` → `useEffect`에서 fetch → `null`이면 스켈레톤, 에러면 재시도 버튼이 달린 `ErrorCard`(`components/Feedback.tsx`).

### 5.2 화면 구성

| 경로 | 파일 | 화면 |
|---|---|---|
| `/` | `app/page.tsx` (174줄) | 홈 — 검색 + **내 종목** + 프리셋 + 제도 설명 |
| `/market` | `app/market/page.tsx` | 시장 둘러보기 — 경보 보드 + 근접도 상위 20 |
| `/stock/[code]` | `app/stock/[code]/page.tsx` | 진단 대시보드 |

홈은 **사용자가 이 서비스를 여는 두 가지 이유**(내 종목 상태 / 사려는 종목 상태)만 남기고, 목록·랭킹은 `/market`으로 분리했다.

주요 컴포넌트: `stock/StockDashboard`(107줄, 데이터 로드 + 3탭) · `stock/DiagnosisView`(262줄, 히어로 + 게이지 + SHAP + 차트) · `stock/WhatIfPanel`(358줄) · `stock/GuidePanel`(398줄, 제약 카드 + 챗) · `Watchlist`(224줄) · `MarketBoard`(234줄) · `SearchBox`(170줄) · `ScenarioChart`(239줄) · `StageLadder`(158줄).
`src/lib/`: `api.ts`(291줄, API 계약 타입) · `labels.ts`(130줄, 라벨·색상 맵) · `watchlist.ts`(95줄) · `theme.ts`(67줄).

### 5.3 화면별 실행 순서

**① 홈 진입 → 내 종목 목록**
`app/page.tsx` 마운트 → `<Watchlist/>` → `useWatchlist()`가 마운트 후 localStorage 읽기 → `codes`가 있으면 `api.watchlist(codes)` → 응답을 **위험한 순서로 정렬**(`STAGE_RANK` 내림차순, 동률이면 `prox_max`) → 행 렌더. 비어 있으면 "샘플로 보기" 버튼(프리셋 3종을 한 번에 담음).

**② 검색 → 진단 이동**
입력 → **180ms 디바운스** → `api.search(q)` → `seqRef` 카운터로 **늦게 도착한 이전 요청 결과 폐기** → 클릭/Enter → `router.push('/stock/{code}?as_of=latest')`.

**③ 진단 페이지**
`StockDashboard`가 `api.diagnose()` 호출 → 응답의 `disclaimer`로 **푸터 면책 문구를 교체** → 히어로는 탭 위에 상시 노출 → 탭 3개(진단/What-if/가이드)는 **전부 마운트한 채 `hidden`으로 전환**한다. 탭을 옮겨도 What-if 입력값과 챗 히스토리가 살아 있어야 하기 때문이다.

**④ What-if**
프리셋 클릭 또는 슬라이더 조작 → `scenario` 배열 갱신 → **400ms 디바운스** → `api.whatif()` → 전/후 신호등 비교 + 확률 변화 + `ScenarioChart` + 일자별 타임라인. **재계산 중에는 이전 결과를 `opacity-50`으로 유지**해 레이아웃이 튀지 않게 한다.

### 5.4 상태 동기화 — 라이브러리 없이 CustomEvent로

```ts
// frontend/src/lib/watchlist.ts:78-95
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
```

- **저장은 종목코드뿐**이다. 보유수량·매입가 같은 개인 금융정보는 받지 않고 서버로도 보내지 않는다. 이 서비스가 보여주는 건 손익이 아니라 경보 상태이기 때문이다.
- **SSR 대응**: 초기값은 항상 `[]`/`false`. 마운트 후에만 실제 값을 읽어 hydration 불일치를 피한다.
- **`ready` 플래그가 필요한 이유**: "비어 있음"과 "아직 안 읽음"은 다르다. `ready=false`일 때 빈 상태 UI를 그리면 새로고침마다 "종목이 없습니다"가 깜빡인다.
- **동기화**: `write()`가 `window.dispatchEvent(new CustomEvent("watchlist:change"))`를 쏘고, 모든 `useWatchlist()` 인스턴스가 이를 듣고 각자 다시 읽는다. **Context도 전역 store도 폴링도 없다.** 다른 탭은 브라우저 표준 `storage` 이벤트로 처리한다.

`lib/theme.ts`도 완전히 같은 구조(`theme:change` 이벤트)이며, 테마는 light → dark → system 순환이다.

### 5.5 시각화 — 알아두면 좋은 트릭 3개

**① `ScenarioChart` — 실선과 점선을 잇는 법**
실제 종가(`Area`)와 시나리오(`Line`)는 별개 시리즈이고 둘 다 `connectNulls={false}`다. 그냥 두면 "오늘"과 "D+1" 사이가 끊긴다. 그래서 **경계 행에 `projected`를 `actual` 값으로 복제**해 두 선이 한 점에서 겹치게 한다. recharts 기능이 아니라 **데이터 가공**이다. 마커는 halt > risk > designation > alert 순으로 그날 **가장 무거운 조치 하나만** 표시한다.

**② `ShapBars` — 0선을 중앙에 고정하지 않는다**

```ts
// frontend/src/components/ShapBars.tsx:22-40
// 0선을 중앙에 고정하지 않고 데이터 범위에 맞춰 놓는다.
// 기여도가 모두 한 방향이면(급등 종목에서 흔하다) 중앙 고정은 트랙 절반을 비운다.
const posMax = Math.max(0, ...sorted.map((c) => c.delta_pp));
const negMax = Math.max(0, ...sorted.map((c) => -c.delta_pp));
const total = posMax + negMax;
...
const zeroPct = (negMax / total) * 100; // 0선의 가로 위치(%)
```

급등 종목은 기여도가 전부 양수라 중앙 고정 시 왼쪽 절반이 빈다. 음수 비중에 비례해 0선을 옮긴다. 또 확률이 0에 가까워 모든 기여도가 0이면 빈 막대 대신 **"지정 확률을 끌어올린 요인이 없어요"** 라고 말한다.

**③ `TrafficLight` / `GaugeBar`**
신호등은 `["red","yellow","blue"]` 순서 고정(실제 신호등처럼 적색이 위). 활성 램프는 radial-gradient + 은은한 맥동 애니메이션, 비활성은 `color-mix`로 옅게 섞는다.
게이지는 `ratio ≥ 1` 빨강 / `≥ 0.5` 노랑 / 그 외 파랑. 채움 폭은 100%로 자르되, 요건을 초과 충족하면 끝단에 `inset` 그림자로 표시한다.

### 5.6 디자인 토큰과 다크모드

`app/globals.css`(309줄)의 `@theme` 블록이 **색·타이포의 유일한 정의처**다. 팔레트는 토스 프로덕션 CSS에서 추출했고, 본문 17px은 토스 TDS와 정부 표준 KRDS가 독립적으로 수렴한 값이다(Pretendard가 광학적으로 작아 보이기 때문).

타이포는 `text-body`(17px) · `text-body-sm`(15) · `text-cell`(14) · `text-label`(13) · `text-badge`(11, 하한).
→ **크기가 곧 "읽어야 하는 글인지"를 뜻한다.** 17px로 못 올릴 문장은 화면에서 뺄 문장이다.

**색 하드코딩 금지 규칙**이 있다. 차트도 hex가 아니라 `"var(--color-signal-blue)"` 문자열을 SVG 속성에 그대로 넘긴다 — SVG presentation attribute가 CSS 변수를 해석하기 때문이다. `lib/labels.ts`의 `SIGNAL_COLORS`도 전부 `var()` 문자열이다.
**이유**: 예전에 팔레트를 바꿨을 때 차트만 옛 색으로 남는 사고가 실제로 있었다.

**다크모드 전환이 리렌더 없이 되는 원리**:
```
토글 클릭 → setTheme() → localStorage 갱신 + <html data-theme> 속성 set/remove
         → CSS 변수(--color-*) 값이 바뀜
         → Tailwind v4가 모든 색 유틸을 var(--color-*)로 컴파일해 뒀으므로
           React 리렌더 없이 전 화면(색 지정 413건)이 즉시 바뀐다
```

다크 토큰은 **두 군데에 중복 정의**된다: `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])`(OS 다크 + 사용자가 라이트를 명시 선택하지 않음)와 `[data-theme="dark"]`(토글로 명시 선택). CSS에는 미디어쿼리와 속성 선택자를 합성하는 문법이 없어 불가피하다. **한쪽만 고치면 값이 어긋난다.**

첫 페인트 깜빡임은 `app/layout.tsx:23`의 인라인 스크립트가 hydration 전에 `data-theme`을 미리 붙여 막는다. 이 때문에 서버 HTML과 클라이언트 DOM의 `<html>` 속성이 달라지므로 `suppressHydrationWarning`을 그 요소에만 붙였다(Next.js 공식 문서 권장 방식, 한 단계 깊이에만 적용되어 자식 트리에는 영향이 없다).

---

## 6. 차별점 ↔ 코드 대응표

| 차별점 | 구현 위치 | 무엇이 실제로 그렇게 만드나 |
|---|---|---|
| ① **역방향 진단** | `rules_engine.rule_proximity()` + `/api/diagnose` | 거래소가 사후 공표하는 대신, 요건 대비 현재 위치(`ratio`)를 먼저 보여준다 |
| ② **설명가능성 UI** | `build_serving_cache.py:255-274` → `shap_text.py` → `ShapBars.tsx` | SHAP을 로짓이 아닌 **보정확률 %p**로 환산하고 소비자 문장으로 번역 |
| ③ **진단→행동 연결** | `/api/guide/{stage}`, `/api/stages` → `GuidePanel.tsx` | 지정 시 제약(증거금 100%·신용 금지·거래정지)을 KRX 원문으로 이어 붙인다 |
| ④ **What-if** | `rules_engine.whatif()` + `main.py:348-376` → `WhatIfPanel`·`ScenarioChart` | 한 요청에 규칙 판정과 모델 확률이 동시에 갱신 |

**비용 0 원칙의 구현 지점**: 챗 기본 경로(키 없으면 규칙 답변) · Pretendard 자체 호스팅(외부 CDN 요청 없음) · 서빙의 캐시 의존(외부 API 호출 없음).

---

## 7. 예상 질문과 답변

**Q. 주가를 예측하는 건가요?**
아니요. 예측 대상은 **거래소의 공식 조치**입니다. 라벨이 "10영업일 내 투자경고 신규 지정"이고, 요건은 KRX 시장감시규정에서 옵니다.

**Q. 규칙이 있는데 왜 모델이 필요한가요?**
규칙은 **오늘을 판정**하고 모델은 **내일을 예측**합니다. 그리고 수치로 답할 수 있습니다 — 규칙 근접도 하나만 쓰면 PR-AUC 0.3026, 모델은 0.4985입니다.

**Q. 확률 57%는 어디서 나온 숫자인가요?**
높음 등급(확률 ≥ 0.30)의 테스트셋 정밀도 0.5656입니다. `metrics.json`을 서버가 읽어 문구를 만들기 때문에 재학습하면 자동으로 바뀝니다.

**Q. 데이터 누수는 없나요?**
세 겹으로 막았습니다. ① 시간순 분할 ② 구간 끝 10영업일 엠바고 ③ 라벨 미확정 구간 검열 제외. 추가로 isotonic 보정기는 검증셋으로만 적합했습니다.

**Q. 왜 전 종목을 학습하지 않았나요?**
유니버스를 "이미 관심권에 든 종목"(주의 이력·예고 활성·근접도 0.30↑)으로 좁혔습니다. 이미 투자경고 중인 종목은 라벨 정의상 제외됩니다.

**Q. SHAP 값을 그대로 보여주면 안 되나요?**
SHAP은 로짓 공간의 값이라 사용자에게 의미가 없습니다. 그래서 그 기여도를 뺀 확률을 다시 계산해 **%p 차이**로 바꿉니다.

**Q. LLM을 쓰나요?**
기본 경로에서는 쓰지 않습니다. 챗은 규정 JSON을 인용하는 키워드 매칭입니다. 운영 비용이 0원입니다.

**Q. 실시간 데이터인가요?**
아니요. **전일 종가 기준**이고 전 화면에 배지로 표시합니다. 무거운 계산은 야간 배치로 캐시에 넣습니다.

**Q. 개인 정보를 수집하나요?**
관심종목의 **종목코드만** 브라우저 localStorage에 저장합니다. 보유수량·매입가는 받지 않고, 서버는 누가 무엇을 담았는지 기록하지 않습니다.

**Q. 요건 수치가 바뀌면요?**
`data/rules_krx.json`만 고치면 규칙 엔진은 서버 재기동으로 즉시 반영됩니다. 다만 캐시 컬럼과 모델 피처는 파이프라인 재실행이 필요합니다(함정 5번).

---

## 8. 알아두면 좋은 함정 13가지

1. **`/api/diagnose`는 모델을 호출하지 않는다.** 확률·SHAP 모두 캐시. 실시간 추론은 `/api/whatif`뿐 — `main.py`에 `shap` 임포트가 없다는 게 증거다.
2. **`prox_max`는 `repeated_caution`을 제외**한다(`rules_engine.py:61-67`). 그런데 What-if의 `hits` 판정은 **4개 전부**를 본다(119-121줄). 신호등과 시뮬레이션 전이가 서로 다른 근거를 쓴다.
3. **`/api/guide/normal`은 404**다. `krx_restrictions.json`의 `stages`에 `normal` 키가 아예 없다. `/api/stages`는 이를 알고 코드로 문구를 채워 정상 응답한다(`main.py:226-227`) — 두 엔드포인트의 동작이 다르다.
4. **근접도 계산이 두 갈래로 존재**한다. 배치의 `prox_*`(pandas 벡터화, **음수 클램프 없음**)와 서빙의 `rule_proximity()`(**`max(ret,0)`으로 클램프**). 같은 JSON을 각자 읽어 따로 구현했다.
5. **JSON을 고쳐도 즉시 반영되는 건 절반뿐이다.** 요청 시 계산하는 근접도는 서버 재기동으로 반영되지만, 캐시된 `prox_max`·`stage`는 `build_features` → `build_serving_cache`를 다시 돌려야 한다(모델 피처까지 바뀌면 재학습도).
6. **`adj_close`는 데이터 마지막 날에 정박**한다. 과거 시점 조회 시 절대가가 실제와 다르다 → `rescale_to_actual()`이 표시용으로 되돌린다. 비율은 불변이라 판정은 안 깨진다.
7. **권리락을 조정하지 않으면** 무상증자가 −57% 폭락으로 잡힌다 → `add_adjusted_close()`.
8. **`alerts_caution.csv`에는 "투자주의"와 "투자경고 지정예고"가 섞여** 있다. `alert_type`으로 구분한다.
9. **`whatif`는 등급(grade)을 돌려주지 않는다.** `prob_after` 수치만 준다. 등급 경계(0.30/0.10)는 `jobs/` 스크립트에만 있고 `main.py`에 노출돼 있지 않다.
10. **`whatif`의 모델 재추론은 `alert_active`를 갱신하지 않는다.** 트랙 A가 `warning_alert`로 전이시켜도 모델 입력 피처는 원래 값 그대로다.
11. **차트 색을 hex로 재선언하면 안 된다.** 팔레트를 바꿔도 차트만 옛 색으로 남는다(실제 발생). `var(--color-*)` 문자열을 쓴다.
12. **다크 토큰은 두 블록에 중복** 정의돼 있다. 한쪽만 고치면 OS 다크와 토글 다크의 색이 달라진다.
13. **headless 브라우저로 dev 서버(3000)를 캡처하면 스켈레톤에서 멈춘다.** HMR WebSocket이 실패해 hydration이 안 된다. `next build && next start -p 3001`로 프로덕션 빌드를 띄워 찍어야 한다.

추가: Python은 반드시 `.venv/bin/python`을 쓴다. anaconda numpy와 충돌해 pandas import가 실패한다.

---

## 9. 용어 사전

| 용어 | 뜻 |
|---|---|
| **지정예고 / 지정** | 거래소가 요건 충족 시 먼저 "예고"하고, 10영업일 안에 조건이 재충족되면 실제 "지정"한다 |
| **근접도(proximity)** | 요건 임계값 대비 현재 수익률의 비율. 1.0 = 충족 |
| **역산(required_next_day_pct)** | 내일 요건에 닿기 위해 필요한 등락률. 방정식의 해 |
| **전이 확률(transition)** | 10영업일 내 투자경고로 **신규 지정될** 확률 |
| **PR-AUC** | 정밀도-재현율 곡선 아래 면적. 양성이 희귀할 때 ROC-AUC보다 정직하다 |
| **isotonic 보정** | 예측 확률을 실제 발생 빈도에 맞추는 단조 증가 변환 |
| **SHAP 기여도(delta_pp)** | 그 피처가 없었다면의 확률과 실제 확률의 차이(%p). 로짓이 아니다 |
| **엠바고** | 분할 경계에서 라벨 기간만큼 잘라내는 것 |
| **검열(censored)** | 데이터 끝단이라 라벨을 확정할 수 없는 구간 |
| **유니버스** | 학습 대상으로 삼은 종목·날짜의 범위 |
| **수정주가(adj_close)** | 권리락을 제거해 연속성을 맞춘 종가 |
| **스냅샷(snapshot)** | 특정 날짜의 전 종목 단면 |

---

## 10. 실행

```bash
# 백엔드 (:8000)
.venv/bin/uvicorn backend.main:app --port 8000

# 프론트 (:3000)
cd frontend && npm run dev
```

파이프라인 재현 (순서 고정, 앞 단계 산출물이 뒤의 입력):

```bash
.venv/bin/python jobs/collect_prices.py        # 시세 (API 키 필요, 오래 걸림)
.venv/bin/python jobs/collect_alerts.py        # 경보 이력 (키 불필요)
.venv/bin/python jobs/build_features.py        # data/features/*.parquet
.venv/bin/python jobs/train_model.py           # model/*
.venv/bin/python jobs/build_serving_cache.py   # data/cache/*
```

규칙 재현율 검증: `.venv/bin/python backend/verify_rules.py`

**환경변수** (`.env`)
- `DATA_GO_KR_API_KEY` — 공공데이터포털 키. `collect_prices.py`에서만 쓴다. Encoding/Decoding 키 어느 쪽을 넣어도 코드가 자동 정규화한다.
- `ANTHROPIC_API_KEY` — **선택**. 설정하면 `/api/chat`이 LLM 경로로 바뀐다. 없으면 규칙 기반으로 동작한다.

---

## 11. 지금 비어 있는 것

- **`requirements.txt` / `pyproject.toml` 없음** — 패키지가 `.venv`에 직접 설치돼 있을 뿐이라 다른 머신에서 재현되지 않는다. 재현성 측면에서 가장 먼저 채울 항목이다. (현재 설치본: fastapi 0.141, xgboost 3.4.0, shap 0.52.0, pandas 3.0.5, scikit-learn 1.9.0)
- `.env.example`에 `ANTHROPIC_API_KEY` 누락
- `build_serving_cache.py`를 자동 실행하는 스케줄러 없음 (현재 수동 실행)
- 상장폐지 종목의 생존 편향 검증을 코드 레벨에서 별도로 하지 않았다
- `rules_krx.json`의 `pending_verification` — 시행세칙 조문 원문 대조가 남아 있다고 JSON 자체가 표시하고 있다

"""트랙 B 학습용 피처·라벨 빌드.

입력: data/raw/prices_*.parquet, index_daily.parquet, alerts_*.csv
출력: data/features/{train,valid,test,recent_2026}.parquet

설계(challenge-spec.md §6.4):
- 라벨: 관측일 t 기준 t+1~t+10 영업일 내 투자경고 지정(KIND 공표 이벤트) 발생 여부
- 유니버스(관심권): (최근 15일 내 투자주의 지정) ∪ (지정예고 후 10일 이내) ∪ (규칙 근접도 ≥ 30%)
  단, 투자경고 지정 중(지정일~해제일)인 날은 제외 — "신규 지정" 예측이므로
- 피처는 t일 종가까지의 정보만 사용. 거래정지일은 시장 캘린더에 맞춰 종가 ffill(제도가 종가 기준이므로)
- 분할: 학습 2021~2024 / 검증 2025H1 / 테스트 2025H2, 각 구간 끝 10영업일 엠바고 제거. 2026은 데모용

실행: .venv/bin/python jobs/build_features.py
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"
OUT_DIR = BASE_DIR / "data" / "features"

RULES = json.loads((BASE_DIR / "data" / "rules_krx.json").read_text(encoding="utf-8"))

LABEL_HORIZON_TD = 10  # 지정예고 → 지정 판정 기간과 동일한 10영업일
EMBARGO_TD = 10
PROXIMITY_UNIVERSE_MIN = 0.30

FEATURES = [
    "ret_1d",
    "ret_3d",
    "ret_5d",
    "ret_15d",
    "ret_60d",
    "prox_ultra_short",
    "prox_short",
    "prox_mid_long",
    "prox_repeat",
    "prox_max",
    "vol_20d",
    "turnover",
    "turnover_z60",
    "value_z60",
    "excess_5d",
    "excess_15d",
    "index_ret_5d",
    "limit_up_cnt_15d",
    "consec_up_days",
    "is_15d_high",
    "mcap_pctile",
    "log_mcap",
    "is_kosdaq",
    "caution_cnt_15d",
    "caution_cnt_90d",
    "warning_cnt_252d",
    "days_since_alert",
    "alert_active",
]


def load_prices() -> pd.DataFrame:
    frames = [pd.read_parquet(p) for p in sorted(RAW_DIR.glob("prices_*.parquet"))]
    df = pd.concat(frames, ignore_index=True)
    df = df[df["market"].isin(["KOSPI", "KOSDAQ"])].copy()  # 코넥스는 MVP 범위 밖
    df["date"] = df["date"].astype(str)
    return df


def build_grid(prices: pd.DataFrame) -> tuple[pd.DataFrame, np.ndarray]:
    """종목별 (상장 구간 × 시장 캘린더) 그리드. 거래 없는 날은 종가 ffill."""
    cal = np.sort(prices["date"].unique())
    di_map = {d: i for i, d in enumerate(cal)}
    prices = prices.assign(di=prices["date"].map(di_map))

    span = prices.groupby("issue_code")["di"].agg(["min", "max"])
    counts = (span["max"] - span["min"] + 1).to_numpy()
    grid = pd.DataFrame(
        {
            "issue_code": np.repeat(span.index.to_numpy(), counts),
            "di": np.concatenate(
                [np.arange(a, b + 1) for a, b in zip(span["min"], span["max"])]
            ),
        }
    )
    df = grid.merge(prices, on=["issue_code", "di"], how="left")
    df = df.sort_values(["issue_code", "di"], ignore_index=True)
    g = df.groupby("issue_code", sort=False)
    for col in ["close", "listed_shares", "market_cap", "market"]:
        df[col] = g[col].ffill()
    df["volume"] = df["volume"].fillna(0)
    df["trading_value"] = df["trading_value"].fillna(0)
    df["date"] = pd.Series(cal[df["di"].to_numpy()], index=df.index)
    df = add_adjusted_close(df)
    return df, cal


ADJUSTMENT_DETECT_THRESHOLD = (
    0.05  # 전일종가×(1+등락률) 대비 5% 이상 괴리 = 기준가 조정 이벤트
)


def add_adjusted_close(df: pd.DataFrame) -> pd.DataFrame:
    """수정주가 재구성 — 무상증자·액면분할 등 권리락을 수익률 계산에서 제거.

    API 등락률(change_pct)은 조정 기준가 대비 값이므로, 실제 종가가
    전일종가×(1+등락률)과 크게 어긋나는 날을 조정 이벤트로 감지하고
    그 비율만큼 과거 종가를 축소해 연속적인 조정 종가를 만든다.
    KRX 지정 요건 판정 자체가 조정 기준가 기반이므로 규칙 재현에도 이 값이 맞다.
    """
    g = df.groupby("issue_code", sort=False)
    prev = g["close"].shift(1)
    expected = prev * (1 + df["change_pct"].fillna(0) / 100)
    factor = (df["close"] / expected).replace([np.inf, -np.inf], np.nan).fillna(1.0)
    factor = factor.where((factor - 1).abs() > ADJUSTMENT_DETECT_THRESHOLD, 1.0)
    cum = factor.groupby(df["issue_code"], sort=False).cumprod()
    total = cum.groupby(df["issue_code"], sort=False).transform("last")
    df["adj_close"] = df["close"] * total / cum  # 마지막 종가에 정박, 과거만 소급 조정
    return df


def add_price_features(df: pd.DataFrame) -> pd.DataFrame:
    g = df.groupby("issue_code", sort=False)
    for n in [1, 3, 5, 15, 60]:
        df[f"ret_{n}d"] = (df["adj_close"] / g["adj_close"].shift(n) - 1) * 100

    # 규칙 근접도 = 현재 수익률 / 요건 임계값 (rules_krx.json 기준)
    thr = {
        r["id"]: r["close_return_threshold_pct"] for r in RULES["warning_alert_rules"]
    }
    df["prox_ultra_short"] = df["ret_3d"] / thr["ultra_short_surge"]
    df["prox_short"] = df["ret_5d"] / thr["short_surge"]
    df["prox_mid_long"] = df["ret_15d"] / thr["mid_long_surge"]
    df["prox_repeat"] = df["ret_15d"] / thr["repeated_caution"]
    df["prox_max"] = df[["prox_ultra_short", "prox_short", "prox_mid_long"]].max(axis=1)

    g = df.groupby("issue_code", sort=False)
    df["vol_20d"] = g["ret_1d"].transform(lambda s: s.rolling(20).std())
    df["turnover"] = df["volume"] / df["listed_shares"].replace(0, np.nan)
    df["turnover_z60"] = g["turnover"].transform(
        lambda s: (s - s.rolling(60).mean()) / s.rolling(60).std()
    )
    df["value_z60"] = g["trading_value"].transform(
        lambda s: (s - s.rolling(60).mean()) / s.rolling(60).std()
    )

    up = df["ret_1d"] > 0
    block = (~up).groupby(df["issue_code"], sort=False).cumsum()
    df["consec_up_days"] = up.groupby([df["issue_code"], block], sort=False).cumsum()
    df["is_limit_up"] = (df["ret_1d"] >= 29.5).astype(float)
    df["limit_up_cnt_15d"] = df.groupby("issue_code", sort=False)[
        "is_limit_up"
    ].transform(lambda s: s.rolling(15, min_periods=1).sum())
    df = df.drop(columns=["is_limit_up"])
    df["is_15d_high"] = (
        df["adj_close"] >= g["adj_close"].transform(lambda s: s.rolling(15).max())
    ).astype(int)

    df["mcap_pctile"] = df.groupby("date")["market_cap"].rank(pct=True)
    df["log_mcap"] = np.log1p(df["market_cap"])
    df["is_kosdaq"] = (df["market"] == "KOSDAQ").astype(int)
    return df


def add_index_features(df: pd.DataFrame) -> pd.DataFrame:
    idx = pd.read_parquet(RAW_DIR / "index_daily.parquet")
    idx["date"] = idx["date"].astype(str)
    idx = idx.sort_values(["index_name", "date"])
    g = idx.groupby("index_name", sort=False)
    for n in [5, 15]:
        idx[f"index_ret_{n}d"] = (idx["close"] / g["close"].shift(n) - 1) * 100
    idx["market"] = idx["index_name"].map({"코스피": "KOSPI", "코스닥": "KOSDAQ"})
    df = df.merge(
        idx[["date", "market", "index_ret_5d", "index_ret_15d"]],
        on=["date", "market"],
        how="left",
    )
    df["excess_5d"] = df["ret_5d"] - df["index_ret_5d"]
    df["excess_15d"] = df["ret_15d"] - df["index_ret_15d"]
    return df


def load_alert_events(
    cal: np.ndarray,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """(투자주의 지정, 지정예고, 투자경고 에피소드)를 캘린더 인덱스로 변환."""
    di_map = {d: i for i, d in enumerate(cal)}

    def to_di(s: pd.Series) -> pd.Series:
        # 휴장일에 찍힌 지정일은 다음 영업일로 매핑
        ymd = pd.to_datetime(s).dt.strftime("%Y%m%d")
        return ymd.map(lambda d: di_map.get(d, int(np.searchsorted(cal, d))))

    caution = pd.read_csv(RAW_DIR / "alerts_caution.csv", dtype={"issue_code": str})
    caution["di"] = to_di(caution["designated_date"])
    caution_days = caution[["issue_code", "di"]].drop_duplicates()
    alerts = caution[caution["alert_type"].str.contains("지정예고", na=False)][
        ["issue_code", "di"]
    ].drop_duplicates()

    warning = pd.read_csv(RAW_DIR / "alerts_warning.csv", dtype={"issue_code": str})
    warning["start_di"] = to_di(warning["designated_date"])
    released = warning["released_date"].astype(str).str.match(r"\d{4}-\d{2}-\d{2}")
    warning["end_di"] = np.where(
        released,
        to_di(warning["released_date"].where(released, warning["designated_date"])),
        len(cal) - 1,
    )
    warning = warning[["issue_code", "start_di", "end_di"]]
    return caution_days, alerts, warning


def add_alert_features(df: pd.DataFrame, cal: np.ndarray) -> pd.DataFrame:
    caution_days, alerts, warning = load_alert_events(cal)

    def flag(events: pd.DataFrame, name: str) -> None:
        ev = events.assign(**{name: 1.0})
        nonlocal df
        df = df.merge(ev, on=["issue_code", "di"], how="left")
        df[name] = df[name].fillna(0)

    flag(caution_days, "caution_flag")
    flag(alerts, "alert_flag")
    flag(
        warning.rename(columns={"start_di": "di"})[
            ["issue_code", "di"]
        ].drop_duplicates(),
        "warning_start",
    )

    df = df.sort_values(["issue_code", "di"], ignore_index=True)
    g = df.groupby("issue_code", sort=False)
    df["caution_cnt_15d"] = g["caution_flag"].transform(
        lambda s: s.rolling(15, min_periods=1).sum()
    )
    df["caution_cnt_90d"] = g["caution_flag"].transform(
        lambda s: s.rolling(90, min_periods=1).sum()
    )
    df["warning_cnt_252d"] = g["warning_start"].transform(
        lambda s: s.rolling(252, min_periods=1).sum()
    )

    alert_di = df["di"].where(df["alert_flag"] > 0)
    df["last_alert_di"] = alert_di.groupby(df["issue_code"], sort=False).ffill()
    df["days_since_alert"] = (df["di"] - df["last_alert_di"]).fillna(999)
    within = RULES["warning_designation"]["within_days_after_alert"]
    df["alert_active"] = (
        (df["days_since_alert"] >= 0) & (df["days_since_alert"] <= within)
    ).astype(int)

    # 투자경고 지정 중 플래그 (구간 이벤트 누적합)
    delta = (
        pd.concat(
            [
                warning.rename(columns={"start_di": "di"})[["issue_code", "di"]].assign(
                    d=1
                ),
                warning.assign(di=warning["end_di"] + 1)[["issue_code", "di"]].assign(
                    d=-1
                ),
            ]
        )
        .groupby(["issue_code", "di"], as_index=False)["d"]
        .sum()
    )
    df = df.merge(delta, on=["issue_code", "di"], how="left")
    df["d"] = df["d"].fillna(0)
    df["in_warning"] = df.groupby("issue_code", sort=False)["d"].cumsum() > 0
    return df.drop(columns=["d", "last_alert_di"])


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


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print("시세 로드·그리드 구성 중...")
    prices = load_prices()
    df, cal = build_grid(prices)
    print(
        f"  그리드 {len(df):,}행, 종목 {df['issue_code'].nunique():,}개, 캘린더 {len(cal)}일"
    )

    print("가격 피처 계산 중...")
    df = add_price_features(df)
    df = add_index_features(df)
    print("경보 이벤트 결합 중...")
    df = add_alert_features(df, cal)
    df = add_label(df)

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
    print(
        f"유니버스: {len(data):,}행 (전체 그리드의 {len(data) / len(df):.1%}), 양성 {int(data['label'].sum()):,}행"
    )

    keep = (
        ["date", "di", "issue_code", "issue_name", "market", "close"]
        + FEATURES
        + ["label", "label_censored"]
    )
    data = data[keep]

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
        "train": cut("20210101", "20241231", embargo=True),
        "valid": cut("20250101", "20250630", embargo=True),
        "test": cut("20250701", "20251231", embargo=False),
        "recent_2026": data[data["date"] >= "20260101"],
    }
    for name, part in splits.items():
        part.to_parquet(OUT_DIR / f"{name}.parquet", index=False)
        pos = int(part["label"].sum())
        print(
            f"  {name}: {len(part):,}행, 양성 {pos:,} ({pos / max(len(part), 1):.2%}), 종목 {part['issue_code'].nunique():,}개"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())

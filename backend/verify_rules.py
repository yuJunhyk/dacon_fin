"""트랙 A 규칙 엔진 재현율 검증.

2025~2026년 실제 '투자경고 지정예고' 공시 사례에 대해, 공시일 종가 기준으로
규칙 엔진이 가격 기반 지정예고 요건 충족(ratio>=1)을 재현하는지 측정한다.
불건전요건(계좌 기반) 유형은 원리적으로 재현 불가하므로 100%가 아닌 것이 정상이며,
이 수치는 검증 노트북·심사 방어("규칙 엔진의 정합성")에 사용된다.

실행: .venv/bin/python backend/verify_rules.py
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rules_engine import rule_proximity  # noqa: E402

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"
LOOKBACK = 16  # 15일 수익률 + 당일


def main() -> int:
    caution = pd.read_csv(RAW_DIR / "alerts_caution.csv", dtype={"issue_code": str})
    events = caution[
        caution["alert_type"].str.contains("지정예고", na=False)
        & (caution["disclosed_date"] >= "2025-01-01")
    ][["issue_code", "disclosed_date"]].drop_duplicates()
    print(f"검증 대상 지정예고 공시: {len(events)}건 (2025-01~)")

    prices = pd.concat(
        [
            pd.read_parquet(
                RAW_DIR / f"prices_{y}.parquet",
                columns=["issue_code", "date", "close", "change_pct"],
            )
            for y in (2024, 2025, 2026)
        ],
        ignore_index=True,
    )
    cal = np.sort(prices["date"].unique())
    di_map = {d: i for i, d in enumerate(cal)}
    prices = prices[prices["issue_code"].isin(set(events["issue_code"]))]

    # 종목별 캘린더 정렬 수정주가 배열 — 권리락(무상증자·액면분할)은
    # 등락률 대비 괴리로 감지해 과거 종가를 소급 조정한다 (build_features와 동일 로직)
    series: dict[str, tuple[int, np.ndarray]] = {}
    for code, part in prices.groupby("issue_code"):
        di = part["date"].map(di_map).to_numpy()
        order = np.argsort(di)
        di = di[order]
        full = np.full(di[-1] - di[0] + 1, np.nan)
        full[di - di[0]] = part["close"].to_numpy()[order]
        close = pd.Series(full).ffill()
        cp = np.zeros(len(full))
        cp[di - di[0]] = part["change_pct"].fillna(0).to_numpy()[order]
        expected = close.shift(1) * (1 + cp / 100)
        factor = (close / expected).replace([np.inf, -np.inf], np.nan).fillna(1.0)
        factor = factor.where((factor - 1).abs() > 0.05, 1.0)
        cum = factor.cumprod()
        adj = (close * cum.iloc[-1] / cum).to_numpy()
        series[code] = (int(di[0]), adj)

    # 종목·캘린더일 기준 주의 지정 이력 (반복지정 유형 판정용)
    caution_days = caution.assign(
        di=caution["designated_date"].map(
            lambda d: di_map.get(str(d).replace("-", ""), -1)
        )
    )
    caution_di = caution_days.groupby("issue_code")["di"].apply(set).to_dict()

    evaluated = hits = 0
    misses = []
    for code, disclosed in events.itertuples(index=False):
        di_e = di_map.get(disclosed.replace("-", ""))
        if di_e is None or code not in series:
            continue
        start, closes = series[code]
        pos = di_e - start
        if (
            pos < LOOKBACK - 1
            or pos >= len(closes)
            or np.isnan(closes[max(0, pos - LOOKBACK + 1) : pos + 1]).any()
        ):
            continue
        window = closes[pos - LOOKBACK + 1 : pos + 1].tolist()
        cnt15 = len([d for d in caution_di.get(code, ()) if di_e - 14 <= d <= di_e])
        prox = rule_proximity(window, caution_cnt_15d=cnt15)
        evaluated += 1
        if any(p["ratio"] is not None and p["ratio"] >= 1.0 for p in prox):
            hits += 1
        elif len(misses) < 5:
            best = max((p["ratio"] or 0) for p in prox)
            misses.append(f"{code} {disclosed} (최대 근접도 {best:.2f})")

    print(
        f"평가 가능: {evaluated}건, 규칙 재현: {hits}건 → 재현율 {hits / evaluated:.1%}"
    )
    print("미재현 예시(불건전요건·기타 유형 추정):", *misses, sep="\n  ")
    return 0


if __name__ == "__main__":
    sys.exit(main())

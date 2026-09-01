"""금융위 주식시세·지수시세 오픈API 일별 수집.

- 주식: 영업일당 1회 호출로 전 종목 스냅샷(약 2,900행) 수집 → data/raw/prices_{year}.parquet
- 지수: 코스피·코스닥 기간 조회 → data/raw/index_daily.parquet
- 기간: 2020-07-01 ~ 2026-08-07 (2021년 피처의 60일 룩백 버퍼 포함)
- 재실행 시 완성된 연도 파일은 건너뛴다(체크포인트).
- API 키는 .env의 DATA_GO_KR_API_KEY. Encoding/Decoding 키 모두 허용(자동 정규화), 값은 로그에 출력하지 않는다.

실행: .venv/bin/python jobs/collect_prices.py
"""

import os
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import unquote

import pandas as pd
import requests
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"

STOCK_URL = "https://apis.data.go.kr/1160100/service/GetStockSecuritiesInfoService/getStockPriceInfo"
INDEX_URL = "https://apis.data.go.kr/1160100/service/GetMarketIndexInfoService/getStockMarketIndex"

START = date(2020, 7, 1)
END = date.today() - timedelta(days=1)  # 전일 종가 기준 — 실행일 전날까지 수집 (주말·휴일은 API가 빈 응답을 주므로 자동 건너뜀)
REQUEST_INTERVAL_SEC = 0.15
MAX_RETRY = 3

STOCK_COLUMNS = {
    "basDt": "date",
    "srtnCd": "issue_code",
    "itmsNm": "issue_name",
    "mrktCtg": "market",
    "clpr": "close",
    "vs": "change",
    "fltRt": "change_pct",
    "mkp": "open",
    "hipr": "high",
    "lopr": "low",
    "trqu": "volume",
    "trPrc": "trading_value",
    "lstgStCnt": "listed_shares",
    "mrktTotAmt": "market_cap",
}
NUMERIC_COLUMNS = [
    "close",
    "change",
    "change_pct",
    "open",
    "high",
    "low",
    "volume",
    "trading_value",
    "listed_shares",
    "market_cap",
]


def load_key() -> str:
    load_dotenv(BASE_DIR / ".env")
    key = os.environ.get("DATA_GO_KR_API_KEY", "")
    if not key:
        raise SystemExit("DATA_GO_KR_API_KEY가 .env에 없음")
    return unquote(key) if "%" in key else key


KEY = load_key()
SESSION = requests.Session()


def call_api(url: str, **params) -> list[dict]:
    """성공 시 item 리스트, 데이터 없는 날은 빈 리스트. 재시도 소진 시 예외."""
    p = {"serviceKey": KEY, "resultType": "json", "numOfRows": 10000, "pageNo": 1}
    p.update(params)
    last_err = "unknown"
    for attempt in range(1, MAX_RETRY + 1):
        try:
            r = SESSION.get(url, params=p, timeout=30)
            if r.status_code != 200:
                last_err = f"HTTP {r.status_code}"
                raise ValueError(last_err)
            body = r.json()["response"]
            if body["header"]["resultCode"] != "00":
                last_err = (
                    f"API {body['header']['resultCode']} {body['header']['resultMsg']}"
                )
                raise ValueError(last_err)
            items = body["body"]["items"]
            rows = items["item"] if items else []
            return [rows] if isinstance(rows, dict) else rows
        except (requests.RequestException, ValueError, KeyError) as e:
            last_err = last_err if isinstance(e, ValueError) else type(e).__name__
            time.sleep(1.5 * attempt)
    raise RuntimeError(f"호출 실패({last_err})")  # 키가 담긴 URL은 노출하지 않는다


def call_api_paged(url: str, **params) -> list[dict]:
    """numOfRows(1만) 초과 결과를 pageNo 순회로 전부 수집한다."""
    all_rows: list[dict] = []
    page = 1
    while True:
        rows = call_api(url, pageNo=page, **params)
        all_rows.extend(rows)
        if len(rows) < 10000:
            return all_rows
        page += 1
        time.sleep(REQUEST_INTERVAL_SEC)


def business_days(start: date, end: date):
    d = start
    while d <= end:
        if d.weekday() < 5:
            yield d
        d += timedelta(days=1)


def collect_stock_year(year: int) -> None:
    out = RAW_DIR / f"prices_{year}.parquet"
    if out.exists():
        print(f"[주식 {year}] 이미 존재 → 건너뜀")
        return
    y_start = max(START, date(year, 1, 1))
    y_end = min(END, date(year, 12, 31))
    frames, failed, holidays = [], [], 0
    for d in business_days(y_start, y_end):
        bas_dt = d.strftime("%Y%m%d")
        try:
            rows = call_api(STOCK_URL, basDt=bas_dt)
        except RuntimeError as e:
            failed.append(bas_dt)
            print(f"  {bas_dt}: {e}")
            continue
        if not rows:
            holidays += 1
            continue
        frames.append(pd.DataFrame(rows))
        time.sleep(REQUEST_INTERVAL_SEC)
    if not frames:
        print(f"[주식 {year}] 수집 결과 없음")
        return
    df = pd.concat(frames, ignore_index=True)[list(STOCK_COLUMNS)].rename(
        columns=STOCK_COLUMNS
    )
    df["issue_code"] = df["issue_code"].astype(str).str.strip().str.zfill(6)
    for c in NUMERIC_COLUMNS:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df.to_parquet(out, index=False)
    print(
        f"[주식 {year}] {df['date'].nunique()}영업일 {len(df):,}행 → {out.name}"
        f" (휴장 추정 {holidays}일, 실패 {len(failed)}일{': ' + ','.join(failed) if failed else ''})"
    )


def collect_indices() -> None:
    out = RAW_DIR / "index_daily.parquet"
    if out.exists():
        print("[지수] 이미 존재 → 건너뜀")
        return
    frames = []
    for idx_nm in [
        "코스피",
        "코스닥",
    ]:  # idxNm은 부분일치라 페이지 순회 후 정확일치로 거른다
        rows = call_api_paged(
            INDEX_URL,
            idxNm=idx_nm,
            beginBasDt=START.strftime("%Y%m%d"),
            endBasDt=END.strftime("%Y%m%d"),
        )
        exact = [r for r in rows if r.get("idxNm") == idx_nm]
        df = pd.DataFrame(exact)[["basDt", "idxNm", "clpr", "fltRt"]].rename(
            columns={
                "basDt": "date",
                "idxNm": "index_name",
                "clpr": "close",
                "fltRt": "change_pct",
            }
        )
        df["close"] = pd.to_numeric(df["close"], errors="coerce")
        df["change_pct"] = pd.to_numeric(df["change_pct"], errors="coerce")
        frames.append(df)
        print(f"[지수] {idx_nm}: {len(df):,}행")
        time.sleep(REQUEST_INTERVAL_SEC)
    pd.concat(frames, ignore_index=True).to_parquet(out, index=False)
    print(f"[지수] 저장 → {out.name}")


def main() -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    collect_indices()
    for year in range(START.year, END.year + 1):
        collect_stock_year(year)
    print(f"\n총 소요 {(time.time() - t0) / 60:.1f}분")
    return 0


if __name__ == "__main__":
    sys.exit(main())

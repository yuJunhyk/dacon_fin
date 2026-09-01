"""KIND 투자유의안내(투자주의/투자경고/투자위험) 지정 이력 수집.

- KIND는 조회 기간을 3년/회로 제한하므로 연 단위로 분할 요청한다.
- 응답은 application/vnd.ms-excel을 표방하는 EUC-KR HTML 테이블이다.
- 산출물: data/raw/alerts_caution.csv, alerts_warning.csv, alerts_risk.csv (UTF-8-sig)

실행: .venv/bin/python jobs/collect_alerts.py
"""

import sys
import time
from datetime import date, timedelta
from io import StringIO
from pathlib import Path

import pandas as pd
import requests

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"

URL = "https://kind.krx.co.kr/investwarn/investattentwarnrisky.do"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
    )
}
PAGE_SIZE = 5000  # 연간 최대 ~2,600행이므로 여유. 근접 시 잘림으로 간주하고 중단한다.
REQUEST_INTERVAL_SEC = 1.0

# 탭별 요청 파라미터와 컬럼 매핑 (2026-08-08 실다운로드로 검증한 스키마)
TABS = {
    "caution": {
        "menuIndex": "1",
        "forward": "invstcautnisu_down",
        "columns_ko": ["번호", "종목명", "종목코드", "유형", "공시일", "지정일"],
        "columns_en": [
            "no",
            "issue_name",
            "issue_code",
            "alert_type",
            "disclosed_date",
            "designated_date",
        ],
    },
    "warning": {
        "menuIndex": "2",
        "forward": "invstwarnisu_down",
        "columns_ko": ["번호", "종목명", "종목코드", "공시일", "지정일", "해제일"],
        "columns_en": [
            "no",
            "issue_name",
            "issue_code",
            "disclosed_date",
            "designated_date",
            "released_date",
        ],
    },
    "risk": {
        "menuIndex": "3",
        "forward": "invstriskisu_down",
        "columns_ko": ["번호", "종목명", "종목코드", "공시일", "지정일", "해제일"],
        "columns_en": [
            "no",
            "issue_name",
            "issue_code",
            "disclosed_date",
            "designated_date",
            "released_date",
        ],
    },
}

# 수집 기간: 학습 2021~2024 / 검증·테스트 2025 / 서비스 최신 2026 YTD
PERIODS = [(f"{y}-01-01", f"{y}-12-31") for y in range(2021, 2026)] + [
    ("2026-01-01", (date.today() - timedelta(days=1)).isoformat())  # 실행일 전날까지 (시세 수집과 동일 기준)
]


def fetch_period(tab: str, start_date: str, end_date: str) -> pd.DataFrame:
    cfg = TABS[tab]
    payload = {
        "method": "investattentwarnriskySub",
        "currentPageSize": str(PAGE_SIZE),
        "pageIndex": "1",
        "menuIndex": cfg["menuIndex"],
        "forward": cfg["forward"],
        "marketType": "",
        "startDate": start_date,
        "endDate": end_date,
    }
    resp = requests.post(URL, data=payload, headers=HEADERS, timeout=60)
    resp.raise_for_status()
    html = resp.content.decode("cp949")

    tables = pd.read_html(StringIO(html), converters={"종목코드": str})
    if not tables:
        raise RuntimeError(f"{tab} {start_date}~{end_date}: 테이블 파싱 실패")
    df = tables[0]

    if list(df.columns) != cfg["columns_ko"]:
        raise RuntimeError(
            f"{tab} {start_date}~{end_date}: 예상 밖 컬럼 {list(df.columns)} — KIND 스키마 변경 여부 확인 필요"
        )
    if len(df) >= PAGE_SIZE - 100:
        raise RuntimeError(
            f"{tab} {start_date}~{end_date}: {len(df)}행 — 페이지 크기 상한 근접, 잘림 의심. 기간을 더 쪼갤 것."
        )

    df.columns = cfg["columns_en"]
    df["issue_code"] = df["issue_code"].astype(str).str.strip().str.zfill(6)
    df["issue_name"] = df["issue_name"].astype(str).str.strip()
    return df.drop(columns=["no"])


def collect_tab(tab: str) -> pd.DataFrame:
    frames = []
    for start_date, end_date in PERIODS:
        df = fetch_period(tab, start_date, end_date)
        print(f"  {tab} {start_date[:4]}: {len(df)}행")
        frames.append(df)
        time.sleep(REQUEST_INTERVAL_SEC)
    merged = pd.concat(frames, ignore_index=True)
    # 기간 경계에 걸친 행(예: 12월 지정·1월 해제)은 양쪽 조회에 중복 등장할 수 있다
    before = len(merged)
    merged = (
        merged.drop_duplicates().sort_values("designated_date").reset_index(drop=True)
    )
    if before - len(merged):
        print(f"  {tab}: 경계 중복 {before - len(merged)}행 제거")
    return merged


def main() -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    summary = {}
    for tab in TABS:
        print(f"[{tab}] 수집 시작")
        df = collect_tab(tab)
        out = RAW_DIR / f"alerts_{tab}.csv"
        df.to_csv(out, index=False, encoding="utf-8-sig")
        summary[tab] = df
        print(f"[{tab}] 총 {len(df)}행 → {out.relative_to(BASE_DIR)}")

    # 검증 1: 2025년 건수를 사전 실측치와 대조 (2026-08-08 KIND 실다운로드 기준)
    expected_2025 = {"caution": 2595, "warning": 414, "risk": 35}
    print("\n[검증] 2025년 건수 대조 (지정일 기준 필터라 실측치와 소폭 차이 가능)")
    for tab, df in summary.items():
        n_2025 = (df["designated_date"].astype(str).str.startswith("2025")).sum()
        print(
            f"  {tab}: 지정일 2025년 {n_2025}행 (사전 실측 전체 {expected_2025[tab]}행)"
        )

    # 검증 2: 지정예고 이벤트 수 (트랙 B 유니버스의 핵심 입력)
    caution = summary["caution"]
    alert_events = caution[caution["alert_type"].str.contains("지정예고", na=False)]
    print(f"\n[검증] 투자경고 지정예고 이벤트: 총 {len(alert_events)}행")
    print(caution["alert_type"].value_counts().head(12).to_string())
    return 0


if __name__ == "__main__":
    sys.exit(main())

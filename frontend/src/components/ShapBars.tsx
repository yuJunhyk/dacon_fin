// SHAP 기여도 — 요인마다 막대(수치)와 소비자 문장을 한 줄로 묶는다.
// 0 기준선 중심으로 확률을 올린 요인은 오른쪽, 내린 요인은 왼쪽. 절댓값 내림차순.
//
// 예전에는 막대 아래에 같은 3요인을 카드로 한 번 더 그렸는데, 같은 정보를 두 번
// 읽게 하는 구조였다. 수치와 문장을 한 항목 안에 두면 한 번만 읽고도 이해된다.
// 색만으로 방향을 전달하지 않도록 부호가 붙은 값(+8.2%p)을 항상 병기한다.

import type { ShapCardData } from "@/lib/api";
import { fmtPp } from "@/lib/labels";
import { InfoTip } from "@/components/InfoTip";

const METHOD_NOTE =
  "모델이 확률을 계산할 때 각 요인이 기여한 정도(SHAP)입니다. 주가 방향 전망이 아니라, 거래소가 투자경고로 지정할 가능성에 대한 기여도입니다.";

export function ShapBars({ cards }: { cards: ShapCardData[] }) {
  if (cards.length === 0) return null;

  const sorted = [...cards].sort(
    (a, b) => Math.abs(b.delta_pp) - Math.abs(a.delta_pp),
  );

  // 0선을 중앙에 고정하지 않고 데이터 범위에 맞춰 놓는다.
  // 기여도가 모두 한 방향이면(급등 종목에서 흔하다) 중앙 고정은 트랙 절반을 비운다.
  const posMax = Math.max(0, ...sorted.map((c) => c.delta_pp));
  const negMax = Math.max(0, ...sorted.map((c) => -c.delta_pp));
  const total = posMax + negMax;

  // 확률이 0에 가까우면 모든 기여도가 0으로 나온다 — 빈 막대 대신 그 사실을 말한다.
  if (total < 0.005) {
    return (
      <div className="rounded-xl border border-line bg-card p-5">
        <p className="text-title-3 font-semibold text-ink">요인별 기여도</p>
        <p className="prose-ko mt-2 text-body text-ink-2">
          지정 확률을 끌어올린 요인이 없어요.
        </p>
      </div>
    );
  }

  const zeroPct = (negMax / total) * 100; // 0선의 가로 위치(%)

  return (
    <div className="rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-title-3 font-semibold text-ink">요인별 기여도</p>
        <InfoTip text={METHOD_NOTE} />
        <p className="text-label text-ink-3">오른쪽으로 갈수록 확률을 올린 요인</p>
      </div>

      <ul className="mt-4 space-y-4">
        {sorted.map((c, i) => {
          const up = c.delta_pp >= 0;
          const widthPct = (Math.abs(c.delta_pp) / total) * 100;
          return (
            <li key={c.feature}>
              <div className="flex items-center gap-3">
                <span
                  className="w-[30%] shrink-0 truncate text-cell text-ink-2 md:w-[24%]"
                  title={c.name_ko}
                >
                  {c.name_ko}
                </span>
                <div className="relative h-5 flex-1 rounded bg-card-deep">
                  <span
                    aria-hidden
                    className="absolute inset-y-0 w-px bg-line"
                    style={{ left: `${zeroPct}%` }}
                  />
                  <span
                    aria-hidden
                    data-dir={up ? "up" : "down"}
                    className="shap-bar absolute inset-y-1 rounded-sm"
                    style={{
                      width: `${widthPct}%`,
                      background: up ? "var(--color-up)" : "var(--color-down)",
                      animationDelay: `${i * 70}ms`,
                      ...(up
                        ? { left: `${zeroPct}%` }
                        : { right: `${100 - zeroPct}%` }),
                    }}
                  />
                </div>
                <span
                  className={`w-[4.5rem] shrink-0 text-right text-cell font-bold tabular-nums ${
                    up ? "text-up" : "text-down"
                  }`}
                >
                  {fmtPp(c.delta_pp)}
                </span>
              </div>
              <p className="prose-ko mt-1.5 text-body text-ink-2 md:ml-[calc(24%+0.75rem)]">
                {c.sentence}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

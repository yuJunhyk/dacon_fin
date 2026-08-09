// SHAP 기여도 수평 막대 — 0 기준선 중심, 확률을 올린 요인은 오른쪽,
// 내린 요인은 왼쪽. 절댓값 내림차순 정렬.
//
// 소비자 문장 카드를 대체하지 않고 그 앞에 놓는다. "수치를 보여주되 문장으로 풀어준다"가
// 이 서비스의 설명 방식이고, 깔끔함을 이유로 근거를 감추지 않는다.
// 색만으로 방향을 전달하지 않도록 부호가 붙은 값(+8.2%p)을 항상 병기한다.

import type { ShapCardData } from "@/lib/api";
import { fmtPp } from "@/lib/labels";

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
        <p className="text-sm font-bold text-ink">요인별 기여도</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          지정 확률을 끌어올린 요인이 없습니다. 모델이 본 어떤 지표도 이 종목의
          지정 가능성을 유의미하게 높이지 않았어요.
        </p>
      </div>
    );
  }

  const zeroPct = (negMax / total) * 100; // 0선의 가로 위치(%)

  return (
    <div className="rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-bold text-ink">요인별 기여도</p>
        <p className="text-2xs text-ink-3">
          오른쪽(빨강)은 지정 확률을 올린 요인, 왼쪽(파랑)은 내린 요인
        </p>
      </div>

      <ul className="mt-4 space-y-2.5">
        {sorted.map((c, i) => {
          const up = c.delta_pp >= 0;
          const widthPct = (Math.abs(c.delta_pp) / total) * 100;
          return (
            <li key={c.feature} className="flex items-center gap-3">
              <span
                className="w-[30%] shrink-0 truncate text-xs text-ink-2 md:w-[24%]"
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
                className={`w-[4.5rem] shrink-0 text-right text-xs font-bold tabular-nums ${
                  up ? "text-up" : "text-down"
                }`}
              >
                {fmtPp(c.delta_pp)}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="mt-3.5 border-t border-line-soft pt-3 text-2xs leading-relaxed text-ink-3">
        모델이 확률을 계산할 때 각 요인이 기여한 정도(SHAP)입니다. 주가 방향
        전망이 아니라 거래소가 투자경고로 지정할 가능성에 대한 기여도입니다.
      </p>
    </div>
  );
}

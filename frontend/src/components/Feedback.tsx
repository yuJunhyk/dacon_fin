// 로딩 스피너 / 오류 카드 — 백엔드 미기동 상황을 명확히 안내한다.

export function Spinner({ label = "불러오는 중…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14">
      <span className="spinner h-8 w-8" aria-hidden />
      <span className="text-sm text-ink-2">{label}</span>
    </div>
  );
}

export function ErrorCard({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-xl border border-signal-red/35 bg-signal-red/8 p-5">
      <p className="text-sm font-semibold text-ink">연결 오류</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg border border-line bg-card-raise px-3.5 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-line"
        >
          다시 시도
        </button>
      )}
    </div>
  );
}

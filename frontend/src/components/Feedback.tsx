// 로딩 스켈레톤·스피너 / 오류 카드 — 백엔드 미기동 상황을 명확히 안내한다.

/** 로딩 자리표시 블록. 실제 콘텐츠와 비슷한 크기로 놓아야 전환 시 화면이 튀지 않는다. */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`animate-pulse rounded-lg bg-card-raise ${className}`}
    />
  );
}

/** 진단 대시보드 로딩 — 히어로 + 탭 + 카드 그리드의 실제 배치를 흉내 낸다. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="종목 진단을 불러오는 중">
      <div className="rounded-xl border border-line bg-card p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="flex items-center gap-6">
            <Skeleton className="h-[168px] w-[76px] rounded-2xl" />
            <div className="space-y-2.5">
              <Skeleton className="h-7 w-44" />
              <Skeleton className="h-10 w-36" />
              <Skeleton className="h-4 w-52" />
            </div>
          </div>
          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
            <Skeleton className="h-[108px]" />
            <Skeleton className="h-[108px]" />
          </div>
        </div>
      </div>
      <Skeleton className="h-11 w-80 rounded-xl" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[180px] rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/** 홈 경보 보드 로딩 — 이벤트 리스트 2단 + 표. */
export function BoardSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="경보 보드를 불러오는 중">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton className="h-[160px] rounded-xl" />
        <Skeleton className="h-[160px] rounded-xl" />
      </div>
      <Skeleton className="h-[420px] rounded-xl" />
    </div>
  );
}

export function Spinner({ label = "불러오는 중…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14">
      <span className="spinner h-8 w-8" aria-hidden />
      <span className="text-body text-ink-2">{label}</span>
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
    <div className="rounded-xl border border-danger-text/25 bg-danger-tint p-5">
      <p className="text-body font-semibold text-ink">연결 오류</p>
      <p className="mt-1.5 text-body leading-relaxed text-ink-2">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg border border-line bg-card-raise px-3.5 py-1.5 text-body font-medium text-ink transition-colors hover:bg-line"
        >
          다시 시도
        </button>
      )}
    </div>
  );
}

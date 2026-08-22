"use client"

import { useEffect } from "react"
import Link from "next/link"

/**
 * 라우트 세그먼트 에러 경계.
 *
 * 없으면 렌더 중 예외가 Next.js 기본 화면으로 떨어진다 — 개발 모드에서는 스택이 그대로 보이고,
 * 프로덕션에서는 사용자가 무엇을 해야 할지 알 수 없는 화면이 뜬다.
 *
 * 여기서 `error.message` 를 그대로 보여주지 않는다. 프로덕션 빌드에서 Next.js 가 서버 예외를
 * 이미 digest 로 치환하지만, 클라이언트에서 던진 예외는 치환되지 않아 내부 구조가 새어나갈 수 있다.
 * 사용자에게 필요한 것은 다음 행동이고, 디버깅에 필요한 것은 digest 다.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // 관측 도구가 붙기 전까지는 콘솔이 유일한 기록처다. 조용히 삼키지 않는다.
    console.error("[route-error]", error)
  }, [error])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-semibold">화면을 그리지 못했습니다</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        일시적인 문제일 수 있습니다. 다시 시도해도 같은 화면이 나오면 잠시 후 접속해 주세요.
      </p>
      {error.digest && (
        <p className="font-mono text-xs text-muted-foreground">오류 ID {error.digest}</p>
      )}
      <div className="flex gap-2">
        <button
          onClick={reset}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          다시 시도
        </button>
        <Link
          href="/"
          className="rounded-md border px-4 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          홈으로
        </Link>
      </div>
    </div>
  )
}

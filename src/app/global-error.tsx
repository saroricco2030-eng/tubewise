"use client"

/**
 * 루트 레이아웃 자체가 실패했을 때의 마지막 경계.
 *
 * 이 컴포넌트는 자신의 `<html>` 과 `<body>` 를 직접 렌더한다 — 루트 레이아웃이 깨진 상황이라
 * 그 안에 있던 폰트·테마·토큰이 하나도 적용되지 않기 때문이다.
 * 그래서 색을 CSS 변수로 쓰지 않고, 두 테마 어디에 얹혀도 읽히는 값만 인라인으로 쓴다.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <html lang="ko">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#12141a",
          color: "#e7e9ee",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "24px",
        }}
      >
        <main style={{ textAlign: "center", maxWidth: "24rem" }}>
          <h1 style={{ fontSize: "1.125rem", fontWeight: 600, margin: "0 0 8px" }}>
            앱을 불러오지 못했습니다
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#98a0ad", margin: "0 0 16px" }}>
            페이지를 새로고침해 주세요. 계속되면 잠시 후 다시 접속해 주세요.
          </p>
          {error.digest && (
            <p
              style={{
                fontFamily: "ui-monospace, monospace",
                fontSize: "0.75rem",
                color: "#6f7684",
                margin: "0 0 16px",
              }}
            >
              오류 ID {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              border: "1px solid #2b303a",
              background: "#1f232b",
              color: "#e7e9ee",
              borderRadius: "6px",
              padding: "8px 16px",
              fontSize: "0.875rem",
              cursor: "pointer",
            }}
          >
            다시 시도
          </button>
        </main>
      </body>
    </html>
  )
}

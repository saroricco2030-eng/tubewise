import Link from "next/link"

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">404</p>
      <h1 className="text-lg font-semibold">그런 페이지가 없습니다</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        주소가 바뀌었거나 삭제된 항목일 수 있습니다.
      </p>
      <Link
        href="/"
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        홈으로
      </Link>
    </div>
  )
}

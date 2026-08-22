import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get("code")

  // 열린 리다이렉트 방어. middleware 와 로그인 화면에는 있는데 이 경로만 빠져 있었다.
  // `//evil.com` · `/\evil.com` · `https://evil.com` 은 전부 앱 밖으로 나간다.
  const requested = searchParams.get("next") ?? "/"
  const next =
    requested.startsWith("/") && !requested.startsWith("//") && !requested.startsWith("/\\")
      ? requested
      : "/"

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`)
}

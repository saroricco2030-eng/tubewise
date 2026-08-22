import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

/**
 * 세션 갱신 + 라우트 보호 + CSP.
 *
 * 고친 것:
 *  · 보호 경로 목록에 대시보드("/")가 빠져 있어 비로그인 사용자가 앱 셸을 그대로 봤다.
 *    이제 공개 경로를 나열하고 **나머지 전부**를 보호한다 — 새 페이지를 추가할 때
 *    목록에 넣는 것을 잊어도 안전한 쪽으로 실패한다.
 *  · redirect 파라미터를 검증 없이 되돌려 열린 리다이렉트가 가능했다.
 */

/** 로그인 없이 볼 수 있는 경로. 이 목록 밖은 전부 보호된다. */
const PUBLIC_PATHS = ["/login", "/signup", "/api/auth/callback"]

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

/**
 * CSP.
 *
 * 기본은 **Report-Only** 다. 검증하지 않은 CSP 를 강제로 켜면 앱이 흰 화면이 되고,
 * 그 상태는 보안이 아니라 장애다. 강제 전환은 코드 수정이 아니라 환경변수로 한다 —
 * 배포별로 다르게 둘 수 있어야 하고, 문제가 생기면 롤백이 재배포 한 번이어야 한다.
 *
 * 전환 절차:
 *   ① Report-Only 로 배포하고 브라우저 콘솔의 위반을 관찰한다
 *   ② 위반이 0 이면 CSP_MODE=enforce 로 올린다
 *   ③ style-src 의 'unsafe-inline' 은 Next.js·Tailwind 가 style 속성을 주입하므로 남는다.
 *      없애려면 스타일 nonce 배선이 따로 필요하다 — 이 앱은 아직 하지 않았다.
 */
const CSP_HEADER_NAME =
  process.env.CSP_MODE === "enforce"
    ? "Content-Security-Policy"
    : "Content-Security-Policy-Report-Only"

function buildContentSecurityPolicy(nonce: string): string {
  const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com",
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseHost}`.trim(),
    "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ")
}

export async function middleware(request: NextRequest) {
  const nonce = crypto.randomUUID().replaceAll("-", "")
  const csp = buildContentSecurityPolicy(nonce)

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-nonce", nonce)
  // 🔴 `'strict-dynamic'` 은 `'self'` 를 무효화한다 — nonce 가 실제로 붙지 않으면
  // **모든 스크립트가 차단되고 앱이 흰 화면이 된다.** 그게 성립하려면 세 가지가 다 필요하다:
  //
  //   ① 요청 헤더에 CSP 를 심는다 (아래 줄). Next.js 는 여기서 nonce 를 읽어
  //      자기 부트스트랩 스크립트에 붙인다.
  //   ② 페이지가 **동적 렌더링**이어야 한다. 정적 프리렌더된 HTML 은 빌드 시점에
  //      만들어져 요청이 없고, 따라서 nonce 를 받을 수 없다.
  //      `src/app/layout.tsx` 가 `headers()` 를 읽어 트리 전체를 동적으로 만든다.
  //   ③ 서드파티가 렌더하는 인라인 스크립트는 nonce 를 **직접 받아야** 한다.
  //      next-themes 의 부트스트랩이 그렇다 — 같은 레이아웃에서 `nonce` prop 으로 넘긴다.
  //
  // 셋 중 하나라도 빠지면 enforce 에서 앱이 죽는다. ②③ 이 빠진 상태를 실측했었다:
  // 스크립트 17개 중 nonce 0개 · body 텍스트 0자 · 하이드레이션 실패.
  // 지금은 셋 다 있고, enforce 로 켠 브라우저에서 CSP 위반 0건을 확인했다.
  requestHeaders.set("Content-Security-Policy", csp)

  let supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // 🔴 조기 return 하는 응답에도 CSP 를 붙인다.
  // 예전에는 헤더 설정이 함수 맨 아래에만 있어, **비로그인 사용자가 받는 모든 응답**
  // (401 JSON · 로그인 리다이렉트)에 CSP 가 붙지 않았다.
  const withCsp = (response: NextResponse) => {
    response.headers.set(CSP_HEADER_NAME, csp)
    return response
  }

  // API 는 리다이렉트하지 않는다 — fetch() 는 로그인 HTML 을 받고 res.json() 에서 죽는다.
  // 각 라우트가 guardRequest 로 401 을 내지만, 미들웨어에서도 같은 모양으로 막는다.
  if (!user && pathname.startsWith("/api/") && !isPublicPath(pathname)) {
    return withCsp(NextResponse.json({ error: "Unauthorized" }, { status: 401 }))
  }

  if (!user && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    url.search = ""
    // 앱 내부 경로만 되돌린다. `//evil.com` 같은 값이 넘어오면 열린 리다이렉트가 된다.
    if (pathname.startsWith("/") && !pathname.startsWith("//")) {
      url.searchParams.set("redirect", pathname)
    }
    return withCsp(NextResponse.redirect(url))
  }

  if (user && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone()
    url.pathname = "/"
    url.search = ""
    return withCsp(NextResponse.redirect(url))
  }

  supabaseResponse.headers.set(CSP_HEADER_NAME, csp)
  return supabaseResponse
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}

import type { Metadata } from "next"
import { headers } from "next/headers"
import { Geist, Geist_Mono } from "next/font/google"
import { ThemeProvider } from "next-themes"
import { Toaster } from "@/components/ui/sonner"
import "./globals.css"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "TubeWise — 보고 끝내지 않는 YouTube 학습",
  description:
    "YouTube 강의에서 지식을 추출하고, 자막 근거가 붙은 회상 문항으로 간격 반복 복습까지 이어갑니다.",
  // 개인 지식베이스다. 검색 색인 대상이 아니다.
  robots: { index: false, follow: false },
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  /**
   * 🔴 middleware 가 심은 요청별 nonce 를 읽어 next-themes 부트스트랩에 넘긴다.
   *
   * 이 줄이 없으면 `CSP_MODE=enforce` 에서 next-themes 의 인라인 스크립트가 차단된다
   * (실측: "Executing inline script violates ... 'strict-dynamic'"). Next.js 는 자기
   * 스크립트에는 nonce 를 붙이지만, 서드파티가 렌더한 인라인 스크립트는 스스로 받아야 한다.
   *
   * 부수 효과가 하나 더 있는데 그게 오히려 핵심이다 — `headers()` 를 읽으면 이 라우트 트리가
   * **동적 렌더링**이 된다. 정적 프리렌더된 페이지는 요청이 없어 nonce 를 받을 수 없고,
   * 그 상태에서 enforce 로 올리면 `'strict-dynamic'` 이 `'self'` 를 무효화해 앱이 흰 화면이
   * 된다. 실제로 그랬다 — 정적 렌더 상태에서 enforce 로 켰을 때 스크립트 17개 중 nonce 가
   * 붙은 것은 0개였고 body 텍스트가 0자였다.
   *
   * 대가: 모든 페이지가 요청마다 서버 렌더된다. 이 앱은 전부 인증 뒤에 있어 캐시할 것이
   * 별로 없으므로 감수한다. 정적 최적화를 되살리려면 CSP 에서 nonce 를 빼야 한다.
   */
  const nonce = (await headers()).get("x-nonce") ?? undefined

  return (
    <html lang="ko" suppressHydrationWarning>
      {/*
        본문 폰트는 시스템 한국어 스택이다. Geist 는 라틴 서브셋만 받으므로 한글 글리프가
        없고, 그대로 본문에 걸면 모든 한국어가 폴백으로 렌더된다 — 웹폰트를 받고도 쓰지 않는 셈.
        Geist Mono 는 숫자·코드에서 실제로 쓰이므로 남긴다(--font-geist-mono).
      */}
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}>
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}

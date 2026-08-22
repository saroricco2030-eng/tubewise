import type { Metadata } from "next"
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      {/*
        본문 폰트는 시스템 한국어 스택이다. Geist 는 라틴 서브셋만 받으므로 한글 글리프가
        없고, 그대로 본문에 걸면 모든 한국어가 폴백으로 렌더된다 — 웹폰트를 받고도 쓰지 않는 셈.
        Geist Mono 는 숫자·코드에서 실제로 쓰이므로 남긴다(--font-geist-mono).
      */}
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}>
        <ThemeProvider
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

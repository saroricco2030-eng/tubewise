import type { NextConfig } from "next"

/**
 * 보안 헤더. 이전 설정에는 하나도 없었다.
 *
 * CSP 는 여기가 아니라 middleware.ts 에 있다 — 요청마다 nonce 가 달라야 하기 때문이다.
 */
const securityHeaders = [
  // ① Clickjacking. frame-ancestors 와 중복이지만 구형 브라우저가 이쪽만 본다.
  { key: "X-Frame-Options", value: "DENY" },
  // ② MIME 스니핑
  { key: "X-Content-Type-Options", value: "nosniff" },
  // ③ Referrer 누수 — 외부로 나갈 때 경로를 빼고 오리진만 보낸다.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // ④ HTTPS 강제 (2년). preload 목록 제출 전에는 includeSubDomains 범위를 먼저 확인할 것.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // ⑤ 이 앱이 쓰지 않는 브라우저 기능을 모두 닫는다.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  // ⑥ Cross-Origin 격리
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
]

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com" },
      { protocol: "https", hostname: "yt3.ggpht.com" },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }]
  },
}

export default nextConfig

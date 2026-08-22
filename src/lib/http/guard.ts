import "server-only"

import { NextResponse } from "next/server"
import type { User } from "@supabase/supabase-js"

import { createClient } from "@/lib/supabase/server"
import { checkOrigin, isMutationAllowed } from "./origin"
import { checkRateLimit, type RateLimitBucket } from "./rate-limit"

/**
 * API Route 공통 관문 — 인증 · Origin(CSRF) · Rate Limit 을 한 곳에 모은다.
 *
 * 라우트마다 흩어 놓으면 새 라우트가 하나를 빠뜨려도 아무도 모른다.
 * (이전 코드에서 실제로 Origin 검사와 Rate Limit 이 어느 라우트에도 없었다.)
 */

export interface GuardSuccess {
  ok: true
  user: User
  supabase: Awaited<ReturnType<typeof createClient>>
}

export interface GuardFailure {
  ok: false
  response: NextResponse
}

export type GuardResult = GuardSuccess | GuardFailure

/**
 * 상태를 바꾸는 요청은 Origin/Referer 가 우리 것이어야 한다.
 * Supabase 세션이 쿠키에 있으므로 이 검사가 없으면 교차 사이트에서 POST 가 통한다.
 *
 * 판정 자체는 순수 함수(lib/http/origin.ts)가 한다 — 그래야 Request 만으로 테스트할 수 있다.
 */
function isSameOrigin(request: Request): boolean {
  return isMutationAllowed(
    checkOrigin({
      requestUrl: request.url,
      origin: request.headers.get("origin"),
      referer: request.headers.get("referer"),
      configuredSiteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? null,
    })
  )
}

export function errorResponse(message: string, status: number, extra?: HeadersInit) {
  return NextResponse.json({ error: message }, { status, headers: extra })
}

export async function guardRequest(
  request: Request,
  bucket: RateLimitBucket
): Promise<GuardResult> {
  const method = request.method.toUpperCase()
  const mutates = method !== "GET" && method !== "HEAD"

  if (mutates && !isSameOrigin(request)) {
    return { ok: false, response: errorResponse("Request origin is not allowed", 403) }
  }

  const supabase = await createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error || !user) {
    return { ok: false, response: errorResponse("Unauthorized", 401) }
  }

  const verdict = checkRateLimit(bucket, user.id)
  if (!verdict.allowed) {
    return {
      ok: false,
      response: errorResponse("Too many requests. Slow down and retry shortly.", 429, {
        "Retry-After": String(verdict.retryAfterSeconds),
      }),
    }
  }

  return { ok: true, user, supabase }
}

/**
 * 예외를 응답으로 바꾼다.
 *
 * 내부 메시지를 그대로 흘리지 않는다 — DB 오류 문구에 컬럼명·제약명이 들어 있고,
 * 그것이 스키마를 그대로 알려준다. 사용자에게 필요한 것은 다음 행동이지 스택이 아니다.
 * 다만 우리가 직접 정의한 오류(도메인 오류)는 사용자에게 보여주려고 만든 문구이므로 통과시킨다.
 */
const USER_FACING_ERROR_NAMES = new Set([
  "AIKeyMissingError",
  "AIRefusalError",
  "ManualResultParseError",
  "TranscriptError",
  "YouTubeQuotaError",
  "JobTooLargeError",
])

export function failureResponse(error: unknown, fallbackMessage: string): NextResponse {
  if (error instanceof Error && USER_FACING_ERROR_NAMES.has(error.name)) {
    return errorResponse(error.message, 400)
  }
  console.error(`[api] ${fallbackMessage}:`, error)
  return errorResponse(fallbackMessage, 500)
}

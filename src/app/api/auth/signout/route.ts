import { NextResponse } from "next/server"

import { errorResponse, guardRequest } from "@/lib/http/guard"
import { createClient } from "@/lib/supabase/server"

/**
 * 로그아웃.
 *
 * 왜 서버 라우트인가: 설정 화면이 `createClient().auth.signOut()` 한 줄을 쓰려고
 * 브라우저 Supabase 클라이언트 전체(199.2 kB raw / 53.1 kB gzip, 빌드 산출물 실측)를
 * 그 라우트 번들에 싣고 있었다. 세션 쿠키는 서버가 지우는 편이 더 확실하기도 하다.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) {
    // 이미 로그아웃 상태여도 성공으로 답한다 — 멱등해야 화면이 분기하지 않는다.
    if (guard.response.status === 401) return NextResponse.json({ signedOut: true })
    return guard.response
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signOut()
  if (error) return errorResponse("로그아웃하지 못했습니다", 500)

  return NextResponse.json({ signedOut: true })
}

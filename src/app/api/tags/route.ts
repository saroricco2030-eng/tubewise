import { NextResponse } from "next/server"

import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 사용자의 태그 목록 + 각 태그에 걸린 요약 수.
 *
 * 001 이 tags·summary_tags 테이블을 만들어 두고 아무도 쓰지 않았다. 태그는
 * summaries.suggested_tags JSONB 안에만 있었고, JSONB 안의 문자열로는 필터를 만들 수 없다.
 * 이 라우트가 그 테이블을 실제로 쓰는 첫 번째 경로다.
 */
export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  try {
    const { data, error } = await guard.supabase
      .from("tags")
      .select("id, name, color, summary_tags(count)")
      .eq("user_id", guard.user.id)
      .order("name", { ascending: true })

    if (error) throw new Error(error.message)

    const tags = (data ?? [])
      .map((tag) => ({
        id: tag.id as string,
        name: tag.name as string,
        color: tag.color as string,
        summaryCount:
          (tag.summary_tags as Array<{ count: number }> | null)?.[0]?.count ?? 0,
      }))
      // 연결이 하나도 없는 태그는 보여주지 않는다 — 고아 태그는 노이즈다.
      .filter((tag) => tag.summaryCount > 0)
      .sort((a, b) => b.summaryCount - a.summaryCount || a.name.localeCompare(b.name, "ko"))

    return NextResponse.json({ tags })
  } catch (error) {
    return failureResponse(error, "태그를 불러오지 못했습니다")
  }
}

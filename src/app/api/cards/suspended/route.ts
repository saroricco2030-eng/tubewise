import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 보류된 카드 목록.
 *
 * 보류는 삭제가 아니다 — 사용자가 보고 되살릴 수 있어야 보류라고 말할 수 있다.
 * 사유별로 나눠서 준다: 사유가 다르면 사용자가 할 일도 다르다.
 *   evidence_unverified — 자막에서 인용을 못 찾았다. 원문을 열어 직접 확인해야 한다.
 *   leech               — 반복해서 틀렸다. 카드를 고치거나 지우는 편이 낫다.
 *   manual              — 사용자가 직접 뺐다.
 */

const QuerySchema = z.object({
  reason: z.enum(["evidence_unverified", "leech", "manual"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export async function GET(request: Request) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const query = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  const { reason, limit } = query.success ? query.data : { reason: undefined, limit: 50 }

  try {
    let request_ = guard.supabase
      .from("learning_cards")
      .select(
        "id, question, answer, source_quote, source_start_seconds, bloom_level, lapses, " +
          "suspended_reason, summary_id, videos(video_id, title)"
      )
      .eq("user_id", guard.user.id)
      .eq("suspended", true)
      .order("created_at", { ascending: false })
      .limit(limit)

    if (reason) request_ = request_.eq("suspended_reason", reason)

    const { data, error } = await request_
    if (error) throw new Error(error.message)

    return NextResponse.json({ cards: data ?? [] })
  } catch (error) {
    return failureResponse(error, "보류 카드를 불러오지 못했습니다")
  }
}

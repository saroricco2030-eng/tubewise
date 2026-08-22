import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 카드 한 장의 보류·해제·삭제.
 *
 * 왜 필요한가: 002 는 근거를 확인하지 못한 카드를 `suspended = true` 로 넣기만 했고,
 * 되살릴 경로를 만들지 않았다. 보류된 카드는 어떤 화면으로도 복구할 수 없었다 —
 * 조용히 버리는 것과 실질적으로 같았다.
 */

const PatchSchema = z.object({
  action: z.enum(["suspend", "unsuspend"]),
})

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const { id } = await context.params
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "잘못된 카드 id 입니다" }, { status: 400 })
  }

  const body = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "action 은 suspend 또는 unsuspend 입니다" }, { status: 400 })
  }

  const suspend = body.data.action === "suspend"

  try {
    const { data, error } = await guard.supabase
      .from("learning_cards")
      .update(
        suspend
          ? { suspended: true, suspended_reason: "manual" }
          : {
              suspended: false,
              suspended_reason: null,
              // 해제한 카드는 지금부터 큐에 들어온다. 과거 만기로 남겨두면
              // 밀린 카드처럼 보여 통계가 왜곡된다.
              due_at: new Date().toISOString(),
            }
      )
      .eq("id", id)
      .eq("user_id", guard.user.id)
      .select("id, suspended, suspended_reason, due_at")
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) return NextResponse.json({ error: "카드를 찾을 수 없습니다" }, { status: 404 })

    return NextResponse.json({ card: data })
  } catch (error) {
    return failureResponse(error, "카드 상태를 바꾸지 못했습니다")
  }
}

/**
 * 카드 삭제. 되돌릴 수 없다.
 *
 * 삭제 전에 무엇이 함께 사라지는지 세어 응답에 담는다 — 카드 하나를 지우면
 * 그 카드의 복습 이력(card_reviews)도 CASCADE 로 함께 사라진다.
 * "1건 삭제" 가 아니라 "카드 1 + 복습 기록 12" 를 말할 수 있어야 한다.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const { id } = await context.params
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "잘못된 카드 id 입니다" }, { status: 400 })
  }

  try {
    const { count: reviewCount, error: countError } = await guard.supabase
      .from("card_reviews")
      .select("id", { count: "exact", head: true })
      .eq("card_id", id)
      .eq("user_id", guard.user.id)

    if (countError) throw new Error(countError.message)

    const { data, error } = await guard.supabase
      .from("learning_cards")
      .delete()
      .eq("id", id)
      .eq("user_id", guard.user.id)
      .select("id")
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) return NextResponse.json({ error: "카드를 찾을 수 없습니다" }, { status: 404 })

    return NextResponse.json({
      deleted: { cards: 1, cardReviews: reviewCount ?? 0 },
    })
  } catch (error) {
    return failureResponse(error, "카드를 삭제하지 못했습니다")
  }
}

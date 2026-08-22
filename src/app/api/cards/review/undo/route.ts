import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { PASSING_QUALITY } from "@/lib/learning/sm2"

/**
 * 마지막 채점 되돌리기.
 *
 * 왜 필요한가: 오타 하나로 "쉬움" 을 누르면 그 카드는 몇 달 뒤로 밀린다. 되돌릴 방법이
 * 없으면 사용자는 채점을 망설이게 되고, 망설이는 채점은 부정확해진다.
 *
 * 복원 근거는 card_reviews 로그다 — 채점 직전 상태(interval_before, ease_before)가
 * 거기 남아 있다. 로그가 없으면 되돌릴 수 없고, 그 사실을 그대로 답한다.
 *
 * 되돌린 복습 로그는 **삭제한다.** 일어나지 않은 일로 만드는 것이 목적이므로
 * 통계와 신규 카드 집계에서도 빠져야 한다.
 */

const BodySchema = z.object({ cardId: z.string().uuid() })

/** 되돌리기에 필요한 로그 행. 005 이전 행에는 *_before 가 NULL 이다. */
interface ReviewLogRow {
  id: string
  interval_before: number
  ease_before: number
  repetitions_before: number | null
  lapses_before: number | null
  suspended_before: boolean | null
  suspended_reason_before: string | null
  quality: number
  reviewed_at: string
}

export async function POST(request: Request) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "cardId 가 필요합니다" }, { status: 400 })
  }

  try {
    // 최근 두 건을 받는다. 첫 건은 되돌릴 채점, 둘째 건은 **그 이전 복습 시각**이다 —
    // last_reviewed_at 을 정확히 복원하려면 후자가 필요하다.
    // 예전에는 그걸 조회하지 않고 first_reviewed_at(최초 복습 시각)을 넣어,
    // 5회 복습한 카드를 되돌리면 마지막 복습 시각이 1회차로 점프했다.
    const { data: recentReviews, error: reviewError } = await guard.supabase
      .from("card_reviews")
      .select(
        "id, interval_before, ease_before, repetitions_before, lapses_before, " +
          "suspended_before, suspended_reason_before, quality, reviewed_at"
      )
      .eq("card_id", body.data.cardId)
      .eq("user_id", guard.user.id)
      .order("reviewed_at", { ascending: false })
      .limit(2)

    if (reviewError) throw new Error(reviewError.message)

    // select 목록을 문자열 연결로 만들면 Supabase 타입 빌더가 정적으로 읽지 못한다.
    const rows = (recentReviews ?? []) as unknown as ReviewLogRow[]
    const lastReview = rows[0]
    const previousReview = rows[1] ?? null

    if (!lastReview) {
      return NextResponse.json({ error: "되돌릴 채점 기록이 없습니다." }, { status: 404 })
    }

    const { data: card, error: cardError } = await guard.supabase
      .from("learning_cards")
      .select("id, repetitions, lapses, first_reviewed_at")
      .eq("id", body.data.cardId)
      .eq("user_id", guard.user.id)
      .maybeSingle()

    if (cardError) throw new Error(cardError.message)
    if (!card) return NextResponse.json({ error: "카드를 찾을 수 없습니다" }, { status: 404 })

    // 🔴 복원값은 **로그가 기록한 직전 상태**를 쓴다. 규칙을 역으로 적용해 추론하지 않는다.
    // 역추론은 실패 채점(q<3)에서 repetitions 가 0 으로 리셋된다는 사실 때문에 원리적으로
    // 불가능했고, 그래서 12회 반복한 카드가 한 번의 오조작으로 신규 카드가 됐다.
    //
    // 005 이전에 기록된 행에는 이 컬럼들이 없다(NULL). 그 경우 정확히 복원할 수 없으므로
    // 규칙 역적용으로 최선을 다하되 **그 사실을 응답에 담는다** — 조용히 근사하지 않는다.
    const hasFullState = lastReview.repetitions_before !== null && lastReview.lapses_before !== null
    const wasFailure = lastReview.quality < PASSING_QUALITY

    const restoredRepetitions = hasFullState
      ? lastReview.repetitions_before
      : wasFailure
        ? card.repetitions
        : Math.max(0, card.repetitions - 1)
    const restoredLapses = hasFullState
      ? lastReview.lapses_before
      : wasFailure
        ? Math.max(0, card.lapses - 1)
        : card.lapses

    const { error: restoreError } = await guard.supabase
      .from("learning_cards")
      .update({
        interval_days: lastReview.interval_before,
        ease_factor: lastReview.ease_before,
        repetitions: restoredRepetitions,
        lapses: restoredLapses,
        due_at: lastReview.reviewed_at,
        // 직전 복습의 시각. 그 채점이 최초였다면 이전 기록이 없으므로 null 이다.
        last_reviewed_at: previousReview?.reviewed_at ?? null,
        first_reviewed_at: previousReview ? card.first_reviewed_at : null,
        // 보류 상태도 로그가 기록한 직전 값으로 되돌린다.
        // 예전에는 leech 만 풀어서, 이 채점이 만든 보류가 아닌데도 조건이 맞으면 풀렸다.
        ...(lastReview.suspended_before !== null
          ? {
              suspended: lastReview.suspended_before,
              suspended_reason: lastReview.suspended_reason_before,
            }
          : {}),
      })
      .eq("id", body.data.cardId)
      .eq("user_id", guard.user.id)

    if (restoreError) throw new Error(restoreError.message)

    // 🔴 이 삭제는 **되돌릴 채점의 id 를 조건에 걸어** 멱등성을 만든다.
    // 같은 요청이 두 번 오면 두 번째는 0행을 지우고, 그 사실이 반환값으로 온다 —
    // 예전에는 조건이 card_id 뿐이라 두 번째 호출이 **그 이전 채점까지** 지웠다.
    const { data: deleted, error: deleteError } = await guard.supabase
      .from("card_reviews")
      .delete()
      .eq("id", lastReview.id)
      .eq("user_id", guard.user.id)
      .select("id")

    if (deleteError) throw new Error(deleteError.message)

    return NextResponse.json({
      cardId: body.data.cardId,
      restoredIntervalDays: lastReview.interval_before,
      restoredEaseFactor: lastReview.ease_before,
      restoredRepetitions,
      undoneQuality: lastReview.quality,
      logRemoved: (deleted?.length ?? 0) > 0,
      // 005 이전 로그라 정확히 복원하지 못했으면 화면이 그렇게 말해야 한다.
      exactRestore: hasFullState,
    })
  } catch (error) {
    return failureResponse(error, "채점을 되돌리지 못했습니다")
  }
}

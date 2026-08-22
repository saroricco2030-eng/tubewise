import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { DEFAULT_LEECH_LAPSE_THRESHOLD } from "@/lib/learning/defaults"
import { isLeech } from "@/lib/learning/queue"
import { scheduleCard, shouldRepeatInSession, type ReviewQuality } from "@/lib/learning/sm2"

const BodySchema = z.object({
  cardId: z.string().uuid(),
  quality: z.number().int().min(0).max(5),
})

const MS_PER_DAY = 86_400_000

/** 채점에 필요한 카드 상태. 컬럼 목록과 이 타입이 짝이다. */
interface CardRow {
  id: string
  ease_factor: number
  interval_days: number
  repetitions: number
  lapses: number
  last_reviewed_at: string | null
  first_reviewed_at: string | null
  suspended: boolean
  suspended_reason: string | null
}

/**
 * 카드 한 장을 채점하고 다음 일정을 계산한다.
 *
 * 일정 계산은 순수 함수(lib/learning/sm2.ts)가, leech 판정은 lib/learning/queue.ts 가 한다.
 * 여기서는 읽기·쓰기만 한다 — 그래야 알고리즘을 테스트하는 데 DB 가 필요 없다.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json(
      { error: body.error.issues[0]?.message ?? "잘못된 요청입니다" },
      { status: 400 }
    )
  }

  const { cardId, quality } = body.data

  try {
    const [cardResult, profileResult] = await Promise.all([
      guard.supabase
        .from("learning_cards")
        .select(
          "id, ease_factor, interval_days, repetitions, lapses, last_reviewed_at, " +
            "first_reviewed_at, suspended, suspended_reason"
        )
        .eq("id", cardId)
        .eq("user_id", guard.user.id)
        .maybeSingle(),
      guard.supabase
        .from("profiles")
        .select("leech_lapse_threshold")
        .eq("id", guard.user.id)
        .maybeSingle(),
    ])

    if (cardResult.error) throw new Error(cardResult.error.message)
    // select 목록을 문자열 연결로 만들면 Supabase 타입 빌더가 정적으로 읽지 못한다.
    // 행 모양을 여기서 명시한다 — DB 스키마(002·003)와 짝을 이룬다.
    const card = cardResult.data as unknown as CardRow | null
    if (!card) return NextResponse.json({ error: "카드를 찾을 수 없습니다" }, { status: 404 })

    // 프로필 읽기 실패를 기본값으로 덮지 않는다. 그렇게 하면 권한 문제(004 이전의
    // GRANT 누락 같은 것)가 "임계값 8" 로 조용히 위장돼 영원히 드러나지 않는다.
    if (profileResult.error) throw new Error(profileResult.error.message)
    const leechThreshold = profileResult.data?.leech_lapse_threshold ?? DEFAULT_LEECH_LAPSE_THRESHOLD

    const reviewedAt = new Date()
    const before = {
      easeFactor: card.ease_factor,
      intervalDays: card.interval_days,
      repetitions: card.repetitions,
      lapses: card.lapses,
    }
    const next = scheduleCard(before, quality as ReviewQuality, reviewedAt)

    // 반복해서 실패하는 카드는 알고리즘이 아니라 카드가 문제다.
    // 계속 큐에 두면 세션 전체가 그 한 장에 잡아먹힌다. 버리지 않고 보류한다.
    const becameLeech = isLeech(next.lapses, leechThreshold)

    const { error: updateError } = await guard.supabase
      .from("learning_cards")
      .update({
        ease_factor: next.easeFactor,
        interval_days: next.intervalDays,
        repetitions: next.repetitions,
        lapses: next.lapses,
        due_at: next.dueAt.toISOString(),
        last_reviewed_at: reviewedAt.toISOString(),
        // 최초 복습 시각은 한 번만 찍는다 — 오늘 몇 장을 새로 시작했는지 세는 근거다.
        first_reviewed_at: card.first_reviewed_at ?? reviewedAt.toISOString(),
        ...(becameLeech ? { suspended: true, suspended_reason: "leech" } : {}),
      })
      .eq("id", cardId)
      .eq("user_id", guard.user.id)

    if (updateError) throw new Error(updateError.message)

    // 로그는 실패해도 채점을 되돌리지 않는다. 다만 조용히 넘기지도 않는다 —
    // 이 로그가 없으면 나중에 스케줄러를 교체할 때 모든 카드가 리셋된다.
    const elapsedDays = card.last_reviewed_at
      ? Math.round((reviewedAt.getTime() - new Date(card.last_reviewed_at).getTime()) / MS_PER_DAY)
      : null

    const { error: logError } = await guard.supabase.from("card_reviews").insert({
      card_id: cardId,
      user_id: guard.user.id,
      quality,
      elapsed_days: elapsedDays,
      interval_before: before.intervalDays,
      interval_after: next.intervalDays,
      ease_before: before.easeFactor,
      ease_after: next.easeFactor,
      // 🔴 되돌리기가 복원할 수 있으려면 **직전 상태 전부**가 로그에 있어야 한다.
      // 예전에는 interval·ease 만 남겨서, 실패 채점(q<3)을 되돌릴 때 이미 0 으로 리셋된
      // repetitions 를 그대로 되돌려 놓고 "복원했다" 고 답했다 —
      // 12회 반복한 카드가 한 번의 오조작으로 신규 카드가 됐다.
      repetitions_before: before.repetitions,
      lapses_before: before.lapses,
      suspended_before: card.suspended,
      suspended_reason_before: card.suspended_reason,
      reviewed_at: reviewedAt.toISOString(),
    })
    if (logError) console.error("[api] card review log failed:", logError.message)

    return NextResponse.json({
      cardId,
      intervalDays: next.intervalDays,
      dueAt: next.dueAt.toISOString(),
      easeFactor: Number(next.easeFactor.toFixed(2)),
      lapses: next.lapses,
      // leech 로 보류되면 세션에서 다시 나오지 않는다 — 두 신호가 충돌하면 안 된다.
      repeatInSession: becameLeech ? false : shouldRepeatInSession(quality as ReviewQuality),
      becameLeech,
      leechThreshold,
      // 로그 적재 실패는 화면이 알아야 한다 — 이 건은 통계에서 빠지고 되돌릴 수도 없다.
      reviewLogged: !logError,
      reviewLogError: logError ? "복습 기록을 저장하지 못했습니다. 이 채점은 되돌릴 수 없습니다." : null,
      wasFirstReview: card.first_reviewed_at === null,
    })
  } catch (error) {
    return failureResponse(error, "채점을 기록하지 못했습니다")
  }
}

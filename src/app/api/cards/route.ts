import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { DEFAULT_DAILY_NEW_CARD_LIMIT } from "@/lib/learning/defaults"
import { planQueue, resolveDayStart } from "@/lib/learning/queue"
import { PASSING_QUALITY } from "@/lib/learning/sm2"

/**
 * 복습 큐 + 학습 상태.
 *
 * 큐는 두 종류를 다르게 다룬다:
 *   · 만기 복습 — 상한 없음. 미루면 부채가 쌓이기만 한다.
 *   · 신규 카드 — 하루 상한(profiles.daily_new_card_limit). 이게 없으면 500편 추출 후
 *     수천 장이 한꺼번에 만기가 되어 큐가 사실상 사용 불가능해진다.
 *
 * 보류 카드는 큐에 뜨지 않지만 **몇 장이 왜 보류됐는지**는 함께 알려준다.
 * 조용히 빼면 사용자는 큐에 있는 것이 전부라고 믿는다.
 */

const CARD_COLUMNS =
  "id, question, answer, source_quote, source_start_seconds, bloom_level, " +
  "ease_factor, interval_days, repetitions, lapses, due_at, last_reviewed_at, " +
  "summary_id, videos(video_id, title)"

const QuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** 클라이언트의 로컬 하루 시작. 서버는 현실적 범위인지만 확인한다. */
  dayStart: z.string().datetime().optional(),
})

const REVIEW_WINDOW_DAYS = 7
/** 최근 이력 조회 상한. 없으면 행 상한에 조용히 걸려 분모가 거짓이 된다. */
const RECENT_REVIEW_LIMIT = 2_000
const MS_PER_DAY = 86_400_000

export async function GET(request: Request) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const query = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  const limit = query.success ? query.data.limit : 20
  const now = new Date()
  const dayStart = resolveDayStart(query.success ? (query.data.dayStart ?? null) : null, now)
  const nowIso = now.toISOString()
  const windowStartIso = new Date(now.getTime() - REVIEW_WINDOW_DAYS * MS_PER_DAY).toISOString()
  const windowEndIso = new Date(now.getTime() + REVIEW_WINDOW_DAYS * MS_PER_DAY).toISOString()

  try {
    const { data: profile, error: profileError } = await guard.supabase
      .from("profiles")
      .select("daily_new_card_limit")
      .eq("id", guard.user.id)
      .maybeSingle()

    if (profileError) throw new Error(profileError.message)
    // 프로필 행이 없으면(트리거 실패 등) 기본값으로 진행하되 조용히 넘기지 않는다.
    const dailyNewCardLimit = profile?.daily_new_card_limit ?? DEFAULT_DAILY_NEW_CARD_LIMIT

    // 카드 통계 전부를 한 번에 센다. 004 는 "오늘 시작한 신규" 만 RPC 밖에 남겨
    // 왕복이 2회였고, 보류 총계를 사유 3종의 합으로 만들어 사유가 NULL 인 보류 카드를
    // 어느 집계에도 넣지 않았다 — 사용자 눈에서 완전히 사라지는 카드가 생겼다.
    const statsResult = await guard.supabase
      .rpc("learning_card_stats", {
        p_now: nowIso,
        p_horizon: windowEndIso,
        p_day_start: dayStart.toISOString(),
      })
      .maybeSingle()

    if (statsResult.error) throw new Error(statsResult.error.message)

    const cardStats = (statsResult.data ?? {
      due_now: 0,
      new_available: 0,
      total: 0,
      due_next_horizon: 0,
      suspended_total: 0,
      suspended_evidence: 0,
      suspended_leech: 0,
      suspended_manual: 0,
      suspended_other: 0,
      new_started_today: 0,
    }) as Record<string, number>

    const newCardsStartedToday = Number(cardStats.new_started_today)
    const plan = planQueue({ dailyNewCardLimit, newCardsStartedToday, batchSize: limit })

    // 만기 복습 먼저. 밀린 것을 앞에 두는 것은 정보 구조가 아니라 학습 판단이다.
    const dueResult = await guard.supabase
      .from("learning_cards")
      .select(CARD_COLUMNS)
      .eq("user_id", guard.user.id)
      .eq("suspended", false)
      .not("last_reviewed_at", "is", null)
      .lte("due_at", nowIso)
      .order("due_at", { ascending: true })
      .limit(plan.dueCardsAllowed)

    if (dueResult.error) throw new Error(dueResult.error.message)
    const dueCards = dueResult.data ?? []

    let newCards: typeof dueCards = []
    const newSlots = Math.max(0, Math.min(plan.newCardsAllowed, limit - dueCards.length))
    if (newSlots > 0) {
      const newResult = await guard.supabase
        .from("learning_cards")
        .select(CARD_COLUMNS)
        .eq("user_id", guard.user.id)
        .eq("suspended", false)
        .is("last_reviewed_at", null)
        .order("created_at", { ascending: true })
        .limit(newSlots)

      if (newResult.error) throw new Error(newResult.error.message)
      newCards = newResult.data ?? []
    }

    // 최근 복습 이력. 스칼라 세 개를 만들려고 7일치 행을 전부 받으므로 상한을 건다 —
    // 상한에 걸리면 분모(recentReviewCount)가 실제보다 작아지고, 그 분모를 화면이
    // "3건 중 2건" 처럼 그대로 쓴다. 잘렸으면 잘렸다고 말해야 한다.
    const recentReviews = await guard.supabase
      .from("card_reviews")
      .select("quality, reviewed_at")
      .eq("user_id", guard.user.id)
      .gte("reviewed_at", windowStartIso)
      .order("reviewed_at", { ascending: false })
      .limit(RECENT_REVIEW_LIMIT)

    if (recentReviews.error) throw new Error(recentReviews.error.message)
    const reviews = recentReviews.data ?? []
    const passed = reviews.filter((r) => r.quality >= PASSING_QUALITY).length
    const reviewedToday = reviews.filter(
      (r) => new Date(r.reviewed_at).getTime() >= dayStart.getTime()
    ).length

    return NextResponse.json({
      cards: [...dueCards, ...newCards],
      plan: {
        dailyNewCardLimit,
        newCardsStartedToday,
        newCardsRemainingToday: plan.newCardsAllowed,
      },
      stats: {
        dueNow: Number(cardStats.due_now),
        newAvailable: Number(cardStats.new_available),
        total: Number(cardStats.total),
        dueNext7Days: Number(cardStats.due_next_horizon),
        reviewedToday,
        // 분모를 함께 보낸다. 비율만 보내면 3건 중 2건도 67% 로 보인다.
        recentReviewCount: reviews.length,
        recentPassCount: passed,
        // 이력이 상한에 걸렸으면 위 두 수치가 최근 일부만 반영한 것이다.
        recentReviewsTruncated: reviews.length >= RECENT_REVIEW_LIMIT,
        suspended: {
          // 총계는 사유의 합이 아니라 suspended 그 자체다 — 사유가 NULL 인 보류 카드도 센다.
          total: Number(cardStats.suspended_total),
          evidenceUnverified: Number(cardStats.suspended_evidence),
          leech: Number(cardStats.suspended_leech),
          manual: Number(cardStats.suspended_manual),
          other: Number(cardStats.suspended_other),
        },
      },
    })
  } catch (error) {
    return failureResponse(error, "복습 큐를 불러오지 못했습니다")
  }
}


import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 요약 상세 조회 · 삭제.
 *
 * GET 은 상세 화면이 필요한 것 전부와 **삭제하면 무엇이 사라지는지**를 함께 준다.
 * 상세 화면은 열자마자 이 두 가지를 다 필요로 하고(삭제 버튼이 헤더에 있다), 나눠 받으면
 * 왕복이 두 번이 된다.
 *
 * 삭제는 되돌릴 수 없다. summaries 를 지우면 CASCADE 로 learning_cards → card_reviews 가
 * 함께 사라지고 videos·transcripts 는 남는다 — **남는 것도 말한다.**
 * 말하지 않으면 "전부 지웠다" 로 읽힌다.
 */

type RouteContext = { params: Promise<{ id: string }> }

type ServerClient = Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>

/** 상세 화면이 실제로 렌더하는 컬럼만. transcripts(*) 는 raw_segments 까지 끌고 온다. */
const DETAIL_COLUMNS =
  "*, videos(id, video_id, title, thumbnail_url, published_at), " +
  "transcripts(id, language, content, character_count)"

/**
 * 무엇이 함께 사라지는지 센다.
 *
 * 🔴 예전에는 카드 id 를 **전부 읽어 배열로 만들고** `.in("card_id", [...])` 로 넘겼다.
 * PostgREST 는 그 배열을 쿼리스트링에 싣는다 — 카드가 수백 장이면 URL 이 서버·프록시의
 * 길이 상한을 넘고, 그때 나는 실패는 "복습 기록 0건" 으로 보이지 않고 **삭제 화면 전체가
 * 죽는다**. 두 값 모두 `head: true` 집계로 바꿔 id 를 나르지 않는다.
 *
 * 복습 기록은 카드를 통해 센다(`learning_cards!inner`) — 조인 조건이 서버에서 평가된다.
 */
async function collectImpact(supabase: ServerClient, userId: string, summaryId: string) {
  const [cardsResult, reviewsResult] = await Promise.all([
    supabase
      .from("learning_cards")
      .select("id", { count: "exact", head: true })
      .eq("summary_id", summaryId)
      .eq("user_id", userId),
    supabase
      .from("card_reviews")
      .select("id, learning_cards!inner(summary_id, user_id)", { count: "exact", head: true })
      .eq("learning_cards.summary_id", summaryId)
      .eq("learning_cards.user_id", userId),
  ])

  if (cardsResult.error) throw new Error(cardsResult.error.message)
  if (reviewsResult.error) throw new Error(reviewsResult.error.message)

  const cardCount = cardsResult.count ?? 0
  const reviewCount = reviewsResult.count ?? 0

  return {
    willDelete: { summaries: 1, learningCards: cardCount, cardReviews: reviewCount },
    willKeep: { videos: 1, transcripts: "영상에 남습니다 — 다시 추출할 때 재사용됩니다" },
  }
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const { id } = await context.params
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "잘못된 요약 id 입니다" }, { status: 400 })
  }

  try {
    const [summaryResult, cardsResult] = await Promise.all([
      guard.supabase
        .from("summaries")
        .select(DETAIL_COLUMNS)
        .eq("id", id)
        .eq("user_id", guard.user.id)
        .maybeSingle(),
      guard.supabase
        .from("learning_cards")
        .select("*")
        .eq("summary_id", id)
        .eq("user_id", guard.user.id)
        .order("created_at", { ascending: true }),
    ])

    if (summaryResult.error) throw new Error(summaryResult.error.message)
    if (!summaryResult.data) {
      return NextResponse.json({ error: "요약을 찾을 수 없습니다" }, { status: 404 })
    }

    const { videos, transcripts, ...summary } = summaryResult.data as unknown as Record<
      string,
      unknown
    >

    return NextResponse.json({
      summary,
      video: videos ?? null,
      transcript: Array.isArray(transcripts) ? (transcripts[0] ?? null) : (transcripts ?? null),
      cards: cardsResult.data ?? [],
      // 카드 조회만 실패한 것은 요약을 못 보여줄 이유가 아니다. 다만 조용히 넘기지 않는다.
      cardsError: cardsResult.error?.message ?? null,
      deleteImpact: await collectImpact(guard.supabase, guard.user.id, id),
    })
  } catch (error) {
    return failureResponse(error, "요약을 불러오지 못했습니다")
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const guard = await guardRequest(request, "reviewGrading")
  if (!guard.ok) return guard.response

  const { id } = await context.params
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "잘못된 요약 id 입니다" }, { status: 400 })
  }

  try {
    const { data: exists, error: existsError } = await guard.supabase
      .from("summaries")
      .select("id, title")
      .eq("id", id)
      .eq("user_id", guard.user.id)
      .maybeSingle()

    if (existsError) throw new Error(existsError.message)
    if (!exists) return NextResponse.json({ error: "요약을 찾을 수 없습니다" }, { status: 404 })

    // 사전: 무엇이 사라지는지 센다.
    const impact = await collectImpact(guard.supabase, guard.user.id, id)

    const { error } = await guard.supabase
      .from("summaries")
      .delete()
      .eq("id", id)
      .eq("user_id", guard.user.id)

    if (error) throw new Error(error.message)

    // 사후: 정말 사라졌는지, 고아가 남지 않았는지 확인한다.
    // 오류가 없다는 것은 성공했다는 뜻이 아니다.
    const { count: orphanCards, error: orphanError } = await guard.supabase
      .from("learning_cards")
      .select("id", { count: "exact", head: true })
      .eq("summary_id", id)

    if (orphanError) {
      // 검증을 못 했으면 못 했다고 말한다. "삭제 완료" 로 뭉개지 않는다.
      return NextResponse.json({
        deleted: impact.willDelete,
        verified: false,
        note: `삭제 요청은 성공했지만 결과를 확인하지 못했습니다: ${orphanError.message}`,
      })
    }

    return NextResponse.json({
      deleted: impact.willDelete,
      verified: (orphanCards ?? 0) === 0,
      orphanCards: orphanCards ?? 0,
    })
  } catch (error) {
    return failureResponse(error, "요약을 삭제하지 못했습니다")
  }
}

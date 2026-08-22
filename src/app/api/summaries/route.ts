import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { buildSearchFilter } from "@/lib/knowledge/search-filter"

/**
 * 지식베이스 목록.
 *
 * 왜 서버 라우트로 옮겼는가: 예전에는 이 화면만 브라우저 Supabase 클라이언트로 DB 를 직접
 * 쳤다. 그 결과 `/knowledge` · `/settings` 등 다섯 라우트가 supabase-js 청크
 * **199.2 kB(gzip 53.1 kB)** 를 추가로 받았고(빌드 산출물 실측), 같은 앱의 `/review` ·
 * `/jobs` 는 `/api/*` 를 써서 그 청크가 없었다 — 데이터 접근 경로가 둘로 갈려 있었다.
 *
 * 경로를 하나로 모으면 번들이 줄고, RLS 밖의 규칙(페이지 크기·컬럼 선택·검색 이스케이프)이
 * 한 곳에 남는다.
 */

/** 한 페이지 크기. 클라이언트가 임의로 키우지 못하게 서버가 정한다. */
export const KNOWLEDGE_PAGE_SIZE = 24

/**
 * 목록 카드가 실제로 렌더하는 컬럼만.
 * `*` 는 summary 전문과 key_points·know_how·action_items JSONB 를 페이지당 통째로 끌고 오는데,
 * 카드는 요약을 세 줄로 잘라 보여줄 뿐 나머지는 한 글자도 쓰지 않는다.
 */
const COLUMNS =
  "id, title, summary, suggested_tags, created_at, is_manual, model_used, " +
  "videos(video_id, title, thumbnail_url), learning_cards(count)"

const QuerySchema = z.object({
  search: z.string().max(200).optional(),
  tagId: z.string().uuid().optional(),
  /** 0-based 페이지. 예전에는 24건 이후로 도달할 방법이 아예 없었다. */
  page: z.coerce.number().int().min(0).max(500).default(0),
})

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "잘못된 조회 조건입니다" },
      { status: 400 }
    )
  }
  const { search, tagId, page } = parsed.data

  try {
    // 태그 필터가 있으면 summary_tags 를 inner join 으로 강제한다 —
    // 기본 join 은 left 라서 태그 없는 요약도 그대로 남는다.
    const selection = tagId ? `${COLUMNS}, summary_tags!inner(tag_id)` : COLUMNS

    const from = page * KNOWLEDGE_PAGE_SIZE
    // 한 건 더 가져와 "다음 페이지가 있는가" 를 판정한다. count 쿼리를 따로 돌지 않는다.
    const to = from + KNOWLEDGE_PAGE_SIZE

    let query = guard.supabase
      .from("summaries")
      .select(selection)
      .eq("user_id", guard.user.id)
      .order("created_at", { ascending: false })
      .range(from, to)

    if (tagId) query = query.eq("summary_tags.tag_id", tagId)

    const searchFilter = buildSearchFilter(search ?? "")
    if (searchFilter) query = query.or(searchFilter)

    const { data, error } = await query
    if (error) throw new Error(error.message)

    const rows = data ?? []
    const hasMore = rows.length > KNOWLEDGE_PAGE_SIZE

    return NextResponse.json({
      summaries: hasMore ? rows.slice(0, KNOWLEDGE_PAGE_SIZE) : rows,
      page,
      pageSize: KNOWLEDGE_PAGE_SIZE,
      hasMore,
    })
  } catch (error) {
    return failureResponse(error, "지식베이스를 불러오지 못했습니다")
  }
}

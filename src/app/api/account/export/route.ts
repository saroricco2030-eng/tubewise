import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 데이터 내보내기 — 이동권(data portability).
 *
 * 이 앱은 사용자가 몇 달에 걸쳐 만든 복습 이력을 들고 있다. 그걸 꺼낼 방법이 없으면
 * 사용자는 앱에 묶인다. 삭제권만 있고 이동권이 없으면 "지우거나 남거나" 뿐이다.
 *
 * 🔴 API 키는 내보내지 **않는다.** 암호화해 보관하는 값을 평문 파일로 내보내면
 * 암호화가 무의미해진다. 사용자는 콘솔에서 자기 키를 다시 볼 수 있다.
 *
 * 🔴 전수검수(2026-08-22)에서 두 가지가 확인됐다:
 *   ① 13개 테이블 중 8개만 읽으면서 `complete: true` 를 냈다.
 *   ② 행 상한(PostgREST Max rows)에 걸려 잘려도 알아채지 못했다 — 개수를 세지 않았다.
 * 둘 다 "빠진 줄 모르는 채 전부 백업했다고 믿는" 형태다. 가장 나쁜 실패다.
 */

export const maxDuration = 120

/** 자막은 한 편에 수만 자다. 기본은 제외하고, 요청할 때만 포함한다. */
const QuerySchema = z.object({
  includeTranscripts: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
})

/**
 * 한 테이블당 가져올 최대 행 수.
 * PostgREST 는 프로젝트 설정(Max rows)에서 응답을 조용히 자른다. 그 값을 여기서 알 수 없으므로
 * **우리가 먼저 명시적으로 범위를 잡고, 상한에 닿았는지를 직접 판정한다.**
 * 상한에 닿으면 잘렸다고 말한다 — 조용히 자른 파일은 "완전한 백업" 으로 읽힌다.
 */
const MAX_ROWS_PER_TABLE = 5_000

interface TableExport {
  name: string
  rows: unknown[]
  error: string | null
  truncated: boolean
}

async function exportTable(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  name: string,
  build: (
    from: ReturnType<typeof supabase.from>
  ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<TableExport> {
  const { data, error } = await build(supabase.from(name))
  if (error) return { name, rows: [], error: error.message, truncated: false }

  const rows = data ?? []
  return { name, rows, error: null, truncated: rows.length >= MAX_ROWS_PER_TABLE }
}

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const query = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  const includeTranscripts = query.success ? query.data.includeTranscripts : false
  const userId = guard.user.id
  const range = (q: { range: (a: number, b: number) => unknown }) =>
    q.range(0, MAX_ROWS_PER_TABLE - 1)

  try {
    // 사용자 컬럼이 있는 테이블 — 직접 필터.
    // 🔴 `select("*")` 를 쓰지 않는다. profiles 는 컬럼 단위 권한이라(005) `*` 확장이
    // 42501 로 실패하고, 설령 통과하더라도 deprecated 평문 키 컬럼과 앞으로 추가될 모든
    // 컬럼이 내보내기 파일에 실려 나간다 — 무엇을 내보내는지 통제할 수 없게 된다.
    const direct: Array<[string, string, string]> = [
      ["summaries", "user_id", "*"],
      ["learning_cards", "user_id", "*"],
      ["card_reviews", "user_id", "*"],
      ["videos", "user_id", "*"],
      ["channels", "user_id", "*"],
      ["playlists", "user_id", "*"],
      ["tags", "user_id", "*"],
      ["processing_jobs", "user_id", "*"],
      [
        "profiles",
        "id",
        "id, preferred_language, daily_new_card_limit, leech_lapse_threshold, created_at, updated_at",
      ],
    ]

    const results = await Promise.all([
      ...direct.map(([table, column, columns]) =>
        exportTable(guard.supabase, table, (from) =>
          range(
            from.select(columns).eq(column, userId) as never
          ) as never
        )
      ),
      // 사용자 컬럼이 없는 것 — 부모를 inner join 해서 가져온다.
      exportTable(guard.supabase, "summary_tags", (from) =>
        range(
          from.select("*, summaries!inner(user_id)").eq("summaries.user_id", userId) as never
        ) as never
      ),
      exportTable(guard.supabase, "job_items", (from) =>
        range(
          from
            .select("*, processing_jobs!inner(user_id)")
            .eq("processing_jobs.user_id", userId) as never
        ) as never
      ),
    ])

    if (includeTranscripts) {
      results.push(
        await exportTable(guard.supabase, "transcripts", (from) =>
          range(
            from.select("*, videos!inner(user_id)").eq("videos.user_id", userId) as never
          ) as never
        )
      )
    }

    const byName = Object.fromEntries(results.map((r) => [r.name, r]))
    const failures = results.filter((r) => r.error).map((r) => `${r.name}: ${r.error}`)
    const truncations = results
      .filter((r) => r.truncated)
      .map((r) => `${r.name}: ${MAX_ROWS_PER_TABLE}행 상한에 도달 — 이후 행이 빠졌습니다`)

    const omissions = [
      ...failures,
      ...truncations,
      ...(includeTranscripts ? [] : ["transcripts: 요청하지 않아 제외됨 (?includeTranscripts=true)"]),
      "user_secrets: API 키는 보안상 내보내지 않습니다",
    ]

    const payload = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 4,
      // 무엇이 빠졌는지가 데이터의 일부다. 파일을 나중에 열었을 때도 알 수 있어야 한다.
      // includeTranscripts=false 는 사용자가 고른 것이므로 불완전으로 세지 않는다.
      complete: failures.length === 0 && truncations.length === 0,
      omissions,
      user: { id: userId, email: guard.user.email },
      profile: byName.profiles?.rows ?? [],
      summaries: byName.summaries?.rows ?? [],
      learningCards: byName.learning_cards?.rows ?? [],
      cardReviews: byName.card_reviews?.rows ?? [],
      videos: byName.videos?.rows ?? [],
      channels: byName.channels?.rows ?? [],
      playlists: byName.playlists?.rows ?? [],
      tags: byName.tags?.rows ?? [],
      summaryTags: byName.summary_tags?.rows ?? [],
      processingJobs: byName.processing_jobs?.rows ?? [],
      jobItems: byName.job_items?.rows ?? [],
      transcripts: byName.transcripts?.rows ?? [],
    }

    const filename = `tubewise-export-${new Date().toISOString().slice(0, 10)}.json`

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: payload.complete ? 200 : 207,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    return failureResponse(error, "데이터를 내보내지 못했습니다")
  }
}

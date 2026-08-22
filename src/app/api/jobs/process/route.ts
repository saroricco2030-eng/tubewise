import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { runExtractionPipeline } from "@/lib/knowledge/extract-pipeline"

/**
 * 작업 한 스텝 — 대기 중인 항목 하나를 잡아 처리한다.
 *
 * 이전 구현에서 고친 것:
 *  ① 요약 실패를 빈 catch 로 삼키고 항목을 "completed" 로 표시했다.
 *     500편을 "완료" 로 보고하면서 지식베이스가 비는 원인이었다.
 *  ② 대기 항목을 select 만 하고 바로 처리해, 탭 두 개를 열면 같은 영상을 두 번 처리했다.
 *     이제 status 를 조건부로 갱신해 **잡은 쪽만** 진행한다(낙관적 클레임).
 *  ③ 진행 카운트를 completed 만 세어 실패분이 진행률에 반영되지 않았다.
 */

/** 항목 하나가 자막 + LLM 추출을 모두 돈다. 짧은 상한에 걸리면 원인 없는 실패로 보인다. */
export const maxDuration = 300

const BodySchema = z.object({ jobId: z.string().uuid() })

export async function POST(request: Request) {
  const guard = await guardRequest(request, "aiExtraction")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "jobId is required" }, { status: 400 })
  }
  const { jobId } = body.data

  try {
    const { data: job, error: jobError } = await guard.supabase
      .from("processing_jobs")
      .select("id, status, metadata")
      .eq("id", jobId)
      .eq("user_id", guard.user.id)
      .maybeSingle()

    if (jobError) throw new Error(jobError.message)
    if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 })
    if (job.status === "cancelled" || job.status === "completed" || job.status === "failed") {
      return NextResponse.json({ status: job.status })
    }

    const claimed = await claimNextItem(guard.supabase, jobId)

    if (claimed === "none_left") {
      const counts = await countItems(guard.supabase, jobId)

      // 🔴 pending 이 0 이어도 **진행 중(extracting·summarizing)인 항목이 남아 있으면**
      // 작업이 끝난 것이 아니다. 예전에는 그 두 상태를 어느 카운트에도 세지 않아,
      // 워커가 죽어 중간 상태로 남은 항목이 있어도 작업을 "완료" 로 닫았다 —
      // processed + failed < total 인데 화면은 완료로 읽었다.
      if (counts.inFlight > 0) {
        return NextResponse.json({
          status: "processing",
          note: "다른 항목이 아직 처리 중입니다",
          ...counts,
        })
      }

      const finalStatus = counts.completed === 0 && counts.failed > 0 ? "failed" : "completed"

      await guard.supabase
        .from("processing_jobs")
        .update({
          status: finalStatus,
          processed_videos: counts.completed,
          failed_videos: counts.failed,
          completed_at: new Date().toISOString(),
          error_message:
            finalStatus === "failed" ? "이 작업의 모든 영상이 처리에 실패했습니다." : null,
        })
        .eq("id", jobId)

      return NextResponse.json({ status: finalStatus, ...counts })
    }

    if (claimed === "contended") {
      // 다른 탭·인스턴스가 방금 가져갔다. 오류가 아니다.
      return NextResponse.json({ status: "processing", note: "another worker claimed the item" })
    }

    if (job.status === "pending") {
      await guard.supabase
        .from("processing_jobs")
        .update({ status: "processing", started_at: new Date().toISOString() })
        .eq("id", jobId)
    }

    const metadata = (job.metadata ?? {}) as Record<string, unknown>
    const playlist =
      typeof metadata.playlistId === "string" && typeof metadata.playlistTitle === "string"
        ? { playlistId: metadata.playlistId, title: metadata.playlistTitle }
        : null

    await processClaimedItem(guard.supabase, guard.user.id, claimed, playlist)

    const counts = await countItems(guard.supabase, jobId)
    await guard.supabase
      .from("processing_jobs")
      .update({ processed_videos: counts.completed, failed_videos: counts.failed })
      .eq("id", jobId)

    return NextResponse.json({ status: "processing", ...counts })
  } catch (error) {
    return failureResponse(error, "Process step failed")
  }
}

interface ClaimedItem {
  id: string
  youtube_video_id: string
  title: string | null
}

type ClaimResult = ClaimedItem | "none_left" | "contended"

/**
 * 대기 항목 하나를 원자적으로 잡는다.
 * `.eq("status", "pending")` 를 UPDATE 조건에 함께 두는 것이 잠금 역할을 한다 —
 * 이미 다른 워커가 상태를 바꿨으면 0행이 갱신되고, 그 사실이 반환값으로 온다.
 */
async function claimNextItem(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  jobId: string
): Promise<ClaimResult> {
  const { data: candidate, error } = await supabase
    .from("job_items")
    .select("id, youtube_video_id, title")
    .eq("job_id", jobId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!candidate) return "none_left"

  const { data: claimed, error: claimError } = await supabase
    .from("job_items")
    .update({ status: "extracting", step: "자막 추출 중…" })
    .eq("id", candidate.id)
    .eq("status", "pending")
    .select("id, youtube_video_id, title")

  if (claimError) throw new Error(claimError.message)
  if (!claimed || claimed.length === 0) return "contended"

  return claimed[0] as ClaimedItem
}

async function processClaimedItem(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  userId: string,
  item: ClaimedItem,
  playlist: { playlistId: string; title: string } | null
): Promise<void> {
  try {
    await supabase
      .from("job_items")
      .update({ status: "summarizing", step: "지식 추출 중…" })
      .eq("id", item.id)

    const result = await runExtractionPipeline(supabase, userId, item.youtube_video_id, {
      knownTitle: item.title,
      playlist,
    })

    await supabase
      .from("job_items")
      .update({
        status: "completed",
        video_id: result.videoRowId,
        title: result.videoTitle,
        // 실측 토큰. 추정치가 아니다 — 작업 합계는 이 열들의 SUM 이다.
        input_tokens: result.cost.inputTokens,
        output_tokens: result.cost.outputTokens,
        step:
          result.evidence.unverifiedCount > 0
            ? `완료 · 근거 미확인 카드 ${result.evidence.unverifiedCount}장 보류`
            : `완료 · 카드 ${result.cardsInserted}장`,
        error_message: null,
      })
      .eq("id", item.id)
  } catch (error) {
    // 실패를 성공으로 표시하지 않는다. 이유를 항목에 남긴다.
    const message = error instanceof Error ? error.message : String(error)
    await supabase
      .from("job_items")
      .update({ status: "failed", step: null, error_message: message.slice(0, 500) })
      .eq("id", item.id)
  }
}

/**
 * 항목 상태 집계.
 *
 * 예전에는 status 별로 head count 를 세 번 돌았다. 이 라우트는 3초 폴링이 계속 때리므로
 * 500편 작업 하나가 그 왕복만 수천 번을 만든다. FILTER 절 RPC 한 번으로 줄인다.
 */
async function countItems(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  jobId: string
): Promise<{ completed: number; failed: number; pending: number; inFlight: number; total: number }> {
  const { data, error } = await supabase.rpc("job_item_stats", { p_job_id: jobId }).maybeSingle()

  if (error) throw new Error(error.message)

  const stats = (data ?? {}) as Record<string, number>
  return {
    completed: Number(stats.completed ?? 0),
    failed: Number(stats.failed ?? 0),
    pending: Number(stats.pending ?? 0),
    inFlight: Number(stats.in_flight ?? 0),
    total: Number(stats.total ?? 0),
  }
}

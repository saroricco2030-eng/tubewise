import { NextResponse } from "next/server"
import { z } from "zod"

import { estimateCost, formatUsd } from "@/lib/ai/cost"
import { failureResponse, guardRequest } from "@/lib/http/guard"
import { readUserSecret } from "@/lib/secrets/store"
import {
  getChannelVideos,
  getPlaylistInfo,
  getPlaylistVideos,
  MAX_VIDEOS_PER_JOB,
} from "@/lib/youtube/data-api"
import { parseYouTubeURL } from "@/lib/youtube/parser"

/**
 * 채널 경로는 getChannelInfo 1회 + playlistItems 최대 10페이지를 동기로 돈다.
 * 플랫폼 기본 실행시간 상한에 걸리면 사용자는 원인 없는 실패를 본다.
 */
export const maxDuration = 120

const JOB_HISTORY_LIMIT = 20
/** 진행 화면이 한 번에 싣는 항목 수. 작업 상한(500)보다 작아도 되도록 화면이 알린다. */
const JOB_ITEM_LIMIT = 200

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const jobId = new URL(request.url).searchParams.get("id")
  // 형식이 틀린 id 를 그대로 넘기면 Postgres 22P02 가 나고 500 이 된다.
  // 같은 저장소의 /api/summaries/[id] 는 같은 상황에 400 을 낸다 — 형태를 맞춘다.
  if (jobId !== null && !z.string().uuid().safeParse(jobId).success) {
    return NextResponse.json({ error: "잘못된 작업 id 입니다" }, { status: 400 })
  }

  try {
    if (jobId) {
      const { data: job, error: jobError } = await guard.supabase
        .from("processing_jobs")
        .select("*")
        .eq("id", jobId)
        .eq("user_id", guard.user.id)
        .maybeSingle()

      if (jobError) throw new Error(jobError.message)
      if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 })

      // 화면이 실제로 쓰는 컬럼만 가져온다. `select("*")` 는 3초 폴링 × 500항목에서
      // 쓰지 않는 컬럼까지 매번 전송한다.
      const [itemsResult, usageResult] = await Promise.all([
        guard.supabase
          .from("job_items")
          .select("id, youtube_video_id, title, status, step, error_message")
          .eq("job_id", jobId)
          .order("created_at", { ascending: true })
          .limit(JOB_ITEM_LIMIT),
        // 토큰 합계는 DB 가 SUM 한다. 행을 전부 받아 JS 에서 더할 이유가 없다.
        guard.supabase.rpc("job_item_stats", { p_job_id: jobId }).maybeSingle(),
      ])

      if (itemsResult.error) throw new Error(itemsResult.error.message)
      if (usageResult.error) throw new Error(usageResult.error.message)

      const rows = itemsResult.data ?? []
      const usage = (usageResult.data ?? { input_tokens: 0, output_tokens: 0 }) as {
        input_tokens: number
        output_tokens: number
      }
      const inputTokens = Number(usage.input_tokens)
      const outputTokens = Number(usage.output_tokens)
      const cost = estimateCost(inputTokens, outputTokens)

      return NextResponse.json({
        job,
        items: rows,
        // 항목 목록이 상한에 걸렸으면 말한다. 조용히 자르면 "전부 표시됨" 으로 읽힌다.
        itemsTruncated: rows.length >= JOB_ITEM_LIMIT,
        usage: {
          inputTokens,
          outputTokens,
          // 토큰은 실측, 금액은 추정. 화면이 그렇게 말해야 한다.
          estimatedUsd: cost.estimatedUsd,
          display: formatUsd(cost.estimatedUsd),
          rateSourceDate: cost.rateSourceDate,
        },
      })
    }

    const { data: jobs, error } = await guard.supabase
      .from("processing_jobs")
      .select("*")
      .eq("user_id", guard.user.id)
      .order("created_at", { ascending: false })
      .limit(JOB_HISTORY_LIMIT)

    // 조회 실패를 빈 목록으로 렌더하지 않는다 — "작업이 없습니다" 는 검증된 0 일 때만.
    if (error) throw new Error(error.message)
    return NextResponse.json({ jobs: jobs ?? [] })
  } catch (error) {
    return failureResponse(error, "Failed to fetch jobs")
  }
}

/**
 * 단일 URL 또는 URL 목록. 목록은 추출 화면의 "여러 URL" 탭이 보낸다.
 * 이전에는 그 탭이 N개를 파싱해 보여주고 실제로는 첫 번째만 처리했다 —
 * 화면이 지키지 못할 약속을 하고 있었다.
 */
const CreateSchema = z.union([
  z.object({ url: z.string().min(1).max(2_000) }),
  z.object({ urls: z.array(z.string().min(1).max(2_000)).min(1).max(MAX_VIDEOS_PER_JOB) }),
])

export async function POST(request: Request) {
  const guard = await guardRequest(request, "jobCreation")
  if (!guard.ok) return guard.response

  const body = CreateSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "url 또는 urls 가 필요합니다" }, { status: 400 })
  }

  // 목록 경로: 영상 URL 만 받는다. 채널·재생목록이 섞여 있으면 어느 것이 빠졌는지 알려준다.
  if ("urls" in body.data) {
    const parsedAll = body.data.urls.map((raw) => ({ raw, parsed: parseYouTubeURL(raw) }))
    const videoEntries = parsedAll.filter((entry) => entry.parsed.type === "video")
    const rejected = parsedAll.filter((entry) => entry.parsed.type !== "video")

    if (videoEntries.length === 0) {
      return NextResponse.json(
        { error: "영상 URL 이 하나도 없습니다. 채널·재생목록은 URL 하나씩 등록해 주세요." },
        { status: 400 }
      )
    }

    // 같은 영상이 두 번 들어오면 job_items 만 늘어나고 두 번 처리된다.
    const seen = new Set<string>()
    const videos = videoEntries
      .map((entry) => ({ videoId: entry.parsed.videoId!, title: "" }))
      .filter((video) => (seen.has(video.videoId) ? false : (seen.add(video.videoId), true)))

    return createJob(guard, body.data.urls.join("\n"), "bulk", videos, {
      requestedCount: body.data.urls.length,
      rejectedCount: rejected.length,
      duplicateCount: videoEntries.length - videos.length,
    })
  }

  const parsed = parseYouTubeURL(body.data.url)

  try {
    const youtubeKey = await readUserSecret(guard.user.id, "youtube")

    let jobType: "channel" | "playlist" | "single"
    let videos: Array<{ videoId: string; title: string }>
    let metadata: Record<string, unknown>
    let reachedLimit = false

    if (parsed.type === "channel") {
      jobType = "channel"
      const source = parsed.channelId || parsed.channelHandle
      if (!source) return NextResponse.json({ error: "Channel id missing" }, { status: 400 })

      const result = await getChannelVideos(source, youtubeKey)
      videos = result.videos.map((v) => ({ videoId: v.videoId, title: v.title }))
      reachedLimit = result.reachedLimit
      metadata = { channelTitle: result.channel.title, channelId: result.channel.channelId }
    } else if (parsed.type === "playlist" && parsed.playlistId) {
      jobType = "playlist"
      const info = await getPlaylistInfo(parsed.playlistId, youtubeKey)
      const result = await getPlaylistVideos(parsed.playlistId, youtubeKey)
      videos = result.videos.map((v) => ({ videoId: v.videoId, title: v.title }))
      reachedLimit = result.reachedLimit
      metadata = { playlistTitle: info.title, playlistId: parsed.playlistId }
    } else if (parsed.type === "video" && parsed.videoId) {
      jobType = "single"
      videos = [{ videoId: parsed.videoId, title: "" }]
      metadata = {}
    } else {
      return NextResponse.json({ error: "인식할 수 없는 YouTube URL 입니다" }, { status: 400 })
    }

    // 빈 목록 처리는 createJob 이 갖는다 — 두 곳에 두면 한쪽만 고쳐진다.
    return createJob(guard, body.data.url, jobType, videos, { ...metadata, reachedLimit })
  } catch (error) {
    return failureResponse(error, "작업을 만들지 못했습니다")
  }
}

type JobKind = "single" | "playlist" | "channel" | "bulk"

/** 작업 행 + 항목 행을 만든다. 단일 URL 경로와 목록 경로가 같은 코드를 쓴다. */
async function createJob(
  guard: Extract<Awaited<ReturnType<typeof guardRequest>>, { ok: true }>,
  sourceUrl: string,
  jobType: JobKind,
  videos: Array<{ videoId: string; title: string }>,
  metadata: Record<string, unknown>
) {
  if (videos.length === 0) {
    return NextResponse.json(
      { error: "영상을 찾지 못했습니다. 비공개이거나 비어 있을 수 있습니다." },
      { status: 400 }
    )
  }

  try {
    const { data: job, error: jobError } = await guard.supabase
      .from("processing_jobs")
      .insert({
        user_id: guard.user.id,
        job_type: jobType,
        source_url: sourceUrl.slice(0, 2_000),
        status: "pending",
        total_videos: videos.length,
        processed_videos: 0,
        failed_videos: 0,
        metadata: { ...metadata, limit: MAX_VIDEOS_PER_JOB },
      })
      .select()
      .single()

    if (jobError || !job) throw new Error(jobError?.message ?? "작업 행이 만들어지지 않았습니다")

    const { error: itemsError } = await guard.supabase.from("job_items").insert(
      videos.map((video) => ({
        job_id: job.id,
        youtube_video_id: video.videoId,
        title: video.title || null,
        status: "pending" as const,
      }))
    )

    if (itemsError) {
      // 항목 없는 작업은 영원히 "처리 중" 으로 남는다. 작업 자체를 실패로 표시한다.
      await guard.supabase
        .from("processing_jobs")
        .update({ status: "failed", error_message: `큐 등록 실패: ${itemsError.message}` })
        .eq("id", job.id)
      throw new Error(itemsError.message)
    }

    return NextResponse.json({
      job,
      videoCount: videos.length,
      // 잘렸으면 잘렸다고 말한다. 조용한 절단은 "전부 처리됨" 으로 읽힌다.
      truncatedToLimit: metadata.reachedLimit === true,
      rejectedCount: metadata.rejectedCount ?? 0,
      duplicateCount: metadata.duplicateCount ?? 0,
      limit: MAX_VIDEOS_PER_JOB,
    })
  } catch (error) {
    return failureResponse(error, "작업을 만들지 못했습니다")
  }
}

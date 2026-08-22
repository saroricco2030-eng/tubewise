import { NextResponse } from "next/server"
import { z } from "zod"

import { formatUsd } from "@/lib/ai/cost"
import { failureResponse, guardRequest } from "@/lib/http/guard"
import { runExtractionPipeline } from "@/lib/knowledge/extract-pipeline"
import { parseYouTubeURL } from "@/lib/youtube/parser"

/**
 * 단일 영상: 자막 추출 → 지식 추출 → 저장까지 한 번에.
 *
 * 긴 강의는 실제로 수 분 걸린다. 플랫폼 기본 실행시간 상한(대개 10~60초)에 걸리면
 * 사용자는 원인을 알 수 없는 실패를 본다. 상한을 명시한다.
 */
export const maxDuration = 300

const BodySchema = z.object({
  url: z.string().min(1).max(2_000),
  language: z.string().min(2).max(10).optional(),
})

export async function POST(request: Request) {
  const guard = await guardRequest(request, "aiExtraction")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "url 이 필요합니다" }, { status: 400 })
  }

  const parsed = parseYouTubeURL(body.data.url)
  if (parsed.type !== "video" || !parsed.videoId) {
    return NextResponse.json(
      {
        error:
          parsed.type === "unknown"
            ? "인식할 수 없는 YouTube URL 입니다."
            : `${parsed.type} URL 입니다. 채널·재생목록은 일괄 처리로 등록해 주세요.`,
      },
      { status: 400 }
    )
  }

  try {
    const result = await runExtractionPipeline(guard.supabase, guard.user.id, parsed.videoId, {
      preferredLanguage: body.data.language,
    })

    // `...result` 를 그대로 펴면 evidence.cards(문항 전문)와 내부 식별자까지 응답에 실린다.
    // 화면이 읽는 것만 보낸다 — 형제 라우트(/api/summarize)도 같은 모양이다.
    return NextResponse.json({
      summaryRowId: result.summaryRowId,
      videoTitle: result.videoTitle,
      cardsInserted: result.cardsInserted,
      tagsLinked: result.tagsLinked,
      transcriptLanguage: result.transcriptLanguage,
      isLanguageFallback: result.isLanguageFallback,
      transcriptCharacterCount: result.transcriptCharacterCount,
      wasTranscriptTruncated: result.wasTranscriptTruncated,
      evidence: {
        verifiedCount: result.evidence.verifiedCount,
        unverifiedCount: result.evidence.unverifiedCount,
      },
      cost: {
        inputTokens: result.cost.inputTokens,
        outputTokens: result.cost.outputTokens,
        estimatedUsd: result.cost.estimatedUsd,
        display: formatUsd(result.cost.estimatedUsd),
        rateSourceDate: result.cost.rateSourceDate,
      },
    })
  } catch (error) {
    return failureResponse(error, "추출에 실패했습니다")
  }
}

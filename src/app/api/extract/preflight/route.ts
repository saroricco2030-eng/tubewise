import { NextResponse } from "next/server"
import { z } from "zod"

import { preflight } from "@/lib/ai/claude"
import { formatUsd, PRICING_GRADE, PRICING_SOURCE_DATE } from "@/lib/ai/cost"
import { failureResponse, guardRequest } from "@/lib/http/guard"
import { readUserSecret } from "@/lib/secrets/store"
import { getVideoInfoOrNull } from "@/lib/youtube/data-api"
import { parseYouTubeURL } from "@/lib/youtube/parser"
import { extractTranscript, measureTranscript } from "@/lib/youtube/transcript"

/**
 * 추출 전 실측 — 토큰 수를 **재고** 나서 진행 여부를 사용자가 정한다.
 *
 * "자막 길이 × 계수" 로 추정하지 않는다. 언어마다 토큰화가 다르고, 추정치가 화면에 뜨면
 * 사용자는 그걸 측정치로 읽는다. countTokens 는 실제 요청과 같은 토크나이저를 쓴다.
 *
 * 금액은 다르다 — 단가가 2차 출처(CLAIMED)이므로 응답이 등급과 기준일을 함께 보낸다.
 * 화면은 그것을 "추정" 이라고 말해야 한다.
 */

export const maxDuration = 60

const BodySchema = z.object({
  url: z.string().min(1).max(2_000),
  language: z.string().min(2).max(10).optional(),
})

export async function POST(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: "url 이 필요합니다" }, { status: 400 })
  }

  const parsed = parseYouTubeURL(body.data.url)
  if (parsed.type !== "video" || !parsed.videoId) {
    return NextResponse.json(
      { error: "영상 URL 이 아닙니다. 채널·재생목록은 일괄 처리로 등록해 주세요." },
      { status: 400 }
    )
  }

  try {
    const [anthropicKey, youtubeKey] = await Promise.all([
      readUserSecret(guard.user.id, "anthropic"),
      readUserSecret(guard.user.id, "youtube"),
    ])

    const meta = await getVideoInfoOrNull(parsed.videoId, youtubeKey)
    const videoTitle = meta?.title ?? `YouTube video ${parsed.videoId}`
    const transcript = await extractTranscript(parsed.videoId, body.data.language ?? "ko")
    const measured = measureTranscript(transcript.fullText)

    const result = await preflight(transcript.timedText, videoTitle, anthropicKey)

    return NextResponse.json({
      videoId: parsed.videoId,
      videoTitle,
      thumbnailUrl: meta?.thumbnailUrl ?? null,
      transcript: {
        language: transcript.language,
        isLanguageFallback: transcript.isLanguageFallback,
        characterCount: measured.characterCount,
        segmentCount: transcript.segments.length,
        totalDurationSeconds: transcript.totalDurationSeconds,
        // 다른 라우트와 같은 이름을 쓴다 — 같은 개념에 세 가지 이름이 있었다.
        wasTranscriptTruncated: result.wasTranscriptTruncated,
      },
      // 실측값
      inputTokens: result.inputTokens,
      // 추정값 — 등급과 기준일을 함께 보낸다
      worstCase: {
        outputTokens: result.worstCaseCost.outputTokens,
        estimatedUsd: result.worstCaseCost.estimatedUsd,
        display: formatUsd(result.worstCaseCost.estimatedUsd),
        rateGrade: PRICING_GRADE,
        rateSourceDate: PRICING_SOURCE_DATE,
      },
    })
  } catch (error) {
    return failureResponse(error, "추출 전 확인에 실패했습니다")
  }
}

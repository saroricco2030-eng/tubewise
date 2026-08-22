import { NextResponse } from "next/server"
import { z } from "zod"

import { buildManualPromptPackage } from "@/lib/ai/manual-mode"
import { failureResponse, guardRequest } from "@/lib/http/guard"
import { extractTranscript, measureTranscript } from "@/lib/youtube/transcript"

const BodySchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "videoId must be an 11-character YouTube id"),
  language: z.string().min(2).max(10).default("ko"),
  /** true 면 수동 모드용 프롬프트까지 함께 만들어 준다. */
  withManualPrompt: z.boolean().default(false),
})

export async function POST(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json({ error: body.error.issues[0]?.message ?? "Invalid body" }, { status: 400 })
  }

  try {
    const transcript = await extractTranscript(body.data.videoId, body.data.language)
    const measured = measureTranscript(transcript.fullText)

    const manual = body.data.withManualPrompt
      ? buildManualPromptPackage(`YouTube video ${transcript.videoId}`, transcript.timedText)
      : null

    return NextResponse.json({
      videoId: transcript.videoId,
      language: transcript.language,
      isLanguageFallback: transcript.isLanguageFallback,
      characterCount: measured.characterCount,
      whitespaceTokenCount: measured.whitespaceTokenCount,
      segmentCount: transcript.segments.length,
      totalDurationSeconds: transcript.totalDurationSeconds,
      fullText: transcript.fullText,
      manualPrompt: manual?.prompt ?? null,
      wasTranscriptTruncated: manual?.wasTranscriptTruncated ?? false,
    })
  } catch (error) {
    return failureResponse(error, "Failed to extract transcript")
  }
}

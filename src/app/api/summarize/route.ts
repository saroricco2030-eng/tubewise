import { NextResponse } from "next/server"
import { z } from "zod"

import { parseManualResult } from "@/lib/ai/manual-mode"
import { failureResponse, guardRequest } from "@/lib/http/guard"
import { persistExtraction } from "@/lib/knowledge/persist"
import { extractTranscript } from "@/lib/youtube/transcript"

/**
 * 수동 모드 저장 경로. 사용자가 다른 AI 에서 받아온 JSON 을 받는다.
 *
 * 자동 경로(/api/extract)와 분리한 이유: 자동 경로는 서버가 자막을 들고 있지만,
 * 수동 경로는 사용자가 브라우저에서 프롬프트를 들고 나갔다 돌아온다.
 * 근거 검증을 하려면 자막이 다시 필요하므로 여기서 한 번 더 가져온다 —
 * 브라우저가 보낸 자막을 믿으면 인용 검증이 무의미해진다(검증 대상이 검증자를 제공하는 꼴).
 */
const BodySchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  language: z.string().min(2).max(10).default("ko"),
  manualResult: z.string().min(2).max(200_000),
  videoTitle: z.string().max(300).optional(),
})

export async function POST(request: Request) {
  const guard = await guardRequest(request, "aiExtraction")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json(
      { error: body.error.issues[0]?.message ?? "Invalid body" },
      { status: 400 }
    )
  }

  try {
    const extraction = parseManualResult(body.data.manualResult)
    const transcript = await extractTranscript(body.data.videoId, body.data.language)

    const persisted = await persistExtraction(guard.supabase, {
      userId: guard.user.id,
      youtubeVideoId: body.data.videoId,
      videoTitle: body.data.videoTitle?.trim() || extraction.title,
      transcript,
      extraction,
      modelUsed: "manual",
      isManual: true,
    })

    return NextResponse.json({
      // /api/extract 와 같은 키를 쓴다. 예전에는 summaryId vs summaryRowId 로 갈려 있어
      // 화면이 두 이름을 각각 알아야 했다.
      summaryRowId: persisted.summaryRowId,
      // 저장된 제목을 돌려준다. 화면이 자기 사본을 표시하면 서버가 무엇을 골랐는지 모른다.
      videoTitle: persisted.videoTitle,
      cardsInserted: persisted.cardsInserted,
      evidence: {
        verifiedCount: persisted.evidence.verifiedCount,
        unverifiedCount: persisted.evidence.unverifiedCount,
      },
    })
  } catch (error) {
    return failureResponse(error, "Failed to save the manual result")
  }
}

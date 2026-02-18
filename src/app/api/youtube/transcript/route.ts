import { NextResponse } from "next/server"
import { extractTranscript } from "@/lib/youtube/transcript"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { videoId, language = "ko" } = await request.json()
    if (!videoId) {
      return NextResponse.json({ error: "videoId is required" }, { status: 400 })
    }

    const result = await extractTranscript(videoId, language)

    return NextResponse.json({
      videoId: result.videoId,
      language: result.language,
      fullText: result.fullText,
      wordCount: result.fullText.split(/\s+/).length,
      segmentCount: result.subtitles.length,
      subtitles: result.subtitles,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to extract transcript"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

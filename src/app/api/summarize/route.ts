import { NextResponse } from "next/server"
import { summarizeTranscript } from "@/lib/ai/claude"
import { parseManualResult } from "@/lib/ai/manual-mode"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { transcript, title, mode = "auto", manualResult, videoId, transcriptId } = body

    if (!transcript && mode !== "manual") {
      return NextResponse.json({ error: "transcript is required" }, { status: 400 })
    }

    let result

    if (mode === "manual" && manualResult) {
      result = parseManualResult(manualResult)
      result.title = result.title || title || "Untitled"
    } else {
      // Get user's Claude API key from profile
      const { data: profile } = await supabase
        .from("profiles")
        .select("claude_api_key")
        .eq("id", user.id)
        .single() as { data: { claude_api_key: string | null } | null }

      result = await summarizeTranscript(
        transcript,
        title || "Untitled",
        profile?.claude_api_key ?? undefined
      )
    }

    // Save summary to DB
    if (videoId) {
      const { data: summary, error } = await supabase
        .from("summaries")
        .upsert(
          {
            video_id: videoId,
            user_id: user.id,
            transcript_id: transcriptId ?? null,
            title: result.title,
            summary: result.summary,
            key_points: result.keyPoints,
            know_how: result.knowHow.map((k) => ({
              title: k.title,
              description: k.description,
              steps: k.steps,
            })),
            action_items: result.actionItems,
            suggested_tags: result.suggestedTags,
            model_used: mode === "manual" ? "manual" : "claude-sonnet-4-5",
            is_manual: mode === "manual",
          },
          { onConflict: "video_id,user_id" }
        )
        .select()
        .single()

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }

      return NextResponse.json({ summary, result })
    }

    return NextResponse.json({ result })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Summarization failed"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

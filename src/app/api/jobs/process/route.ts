import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { extractTranscript } from "@/lib/youtube/transcript"
import { summarizeTranscript } from "@/lib/ai/claude"

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { jobId } = await request.json()
    if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 })

    // Check job belongs to user and is active
    const { data: job } = await supabase
      .from("processing_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", user.id)
      .single() as { data: { id: string; status: string; user_id: string } | null }

    if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 })
    if (job.status === "cancelled") {
      return NextResponse.json({ status: "cancelled" })
    }

    // Get next pending item
    const { data: nextItem } = await supabase
      .from("job_items")
      .select("*")
      .eq("job_id", jobId)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(1)
      .single() as { data: { id: string; youtube_video_id: string; title: string | null } | null }

    if (!nextItem) {
      // All items processed - mark job complete
      await supabase
        .from("processing_jobs")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", jobId)

      return NextResponse.json({ status: "completed" })
    }

    // Update job to processing if pending
    if (job.status === "pending") {
      await supabase
        .from("processing_jobs")
        .update({ status: "processing", started_at: new Date().toISOString() })
        .eq("id", jobId)
    }

    // Process the item
    try {
      // Step 1: Extract transcript
      await supabase
        .from("job_items")
        .update({ status: "extracting", step: "Extracting transcript...", updated_at: new Date().toISOString() })
        .eq("id", nextItem.id)

      const transcriptResult = await extractTranscript(nextItem.youtube_video_id)

      // Save video to DB
      const { data: video } = await supabase
        .from("videos")
        .upsert(
          {
            user_id: user.id,
            video_id: nextItem.youtube_video_id,
            title: nextItem.title || `Video ${nextItem.youtube_video_id}`,
          },
          { onConflict: "user_id,video_id" }
        )
        .select()
        .single() as { data: { id: string } | null }

      if (video) {
        // Save transcript
        await supabase.from("transcripts").upsert(
          {
            video_id: video.id,
            language: transcriptResult.language,
            content: transcriptResult.fullText,
            raw_segments: transcriptResult.subtitles,
            word_count: transcriptResult.fullText.split(/\s+/).length,
          },
          { onConflict: "video_id,language" }
        )

        // Update job item with video reference
        await supabase
          .from("job_items")
          .update({ video_id: video.id })
          .eq("id", nextItem.id)

        // Step 2: Summarize
        await supabase
          .from("job_items")
          .update({ status: "summarizing", step: "Summarizing with AI...", updated_at: new Date().toISOString() })
          .eq("id", nextItem.id)

        try {
          // Get user's Claude API key
          const { data: profile } = await supabase
            .from("profiles")
            .select("claude_api_key")
            .eq("id", user.id)
            .single() as { data: { claude_api_key: string | null } | null }

          const summaryResult = await summarizeTranscript(
            transcriptResult.fullText,
            nextItem.title || `Video ${nextItem.youtube_video_id}`,
            profile?.claude_api_key ?? undefined
          )

          // Save summary
          await supabase.from("summaries").upsert(
            {
              video_id: video.id,
              user_id: user.id,
              title: summaryResult.title,
              summary: summaryResult.summary,
              key_points: summaryResult.keyPoints,
              know_how: summaryResult.knowHow,
              action_items: summaryResult.actionItems,
              suggested_tags: summaryResult.suggestedTags,
              model_used: "claude-sonnet-4-5",
              is_manual: false,
            },
            { onConflict: "video_id,user_id" }
          )
        } catch {
          // Summarization failed (no API key etc) - still mark as complete since transcript was saved
        }
      }

      // Mark item as completed
      await supabase
        .from("job_items")
        .update({ status: "completed", step: "Done", updated_at: new Date().toISOString() })
        .eq("id", nextItem.id)

      // Update job progress
      const { count: completed } = await supabase
        .from("job_items")
        .select("*", { count: "exact", head: true })
        .eq("job_id", jobId)
        .eq("status", "completed")

      await supabase
        .from("processing_jobs")
        .update({ processed_videos: completed ?? 0 })
        .eq("id", jobId)

    } catch (error) {
      const errMsg = error instanceof Error ? error.message : "Processing failed"

      await supabase
        .from("job_items")
        .update({ status: "failed", error_message: errMsg, updated_at: new Date().toISOString() })
        .eq("id", nextItem.id)

      // Update failed count
      const { count: failed } = await supabase
        .from("job_items")
        .select("*", { count: "exact", head: true })
        .eq("job_id", jobId)
        .eq("status", "failed")

      await supabase
        .from("processing_jobs")
        .update({ failed_videos: failed ?? 0 })
        .eq("id", jobId)
    }

    return NextResponse.json({ status: "processing" })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Process step failed"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { parseYouTubeURL } from "@/lib/youtube/parser"
import { getChannelVideos, getPlaylistVideos, getPlaylistInfo } from "@/lib/youtube/data-api"

// GET: List jobs or get specific job
export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const jobId = searchParams.get("id")

    if (jobId) {
      const { data: job } = await supabase
        .from("processing_jobs")
        .select("*")
        .eq("id", jobId)
        .eq("user_id", user.id)
        .single()

      const { data: items } = await supabase
        .from("job_items")
        .select("*")
        .eq("job_id", jobId)
        .order("created_at", { ascending: true })

      return NextResponse.json({ job, items: items ?? [] })
    }

    const { data: jobs } = await supabase
      .from("processing_jobs")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20)

    return NextResponse.json({ jobs: jobs ?? [] })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch jobs"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

// POST: Create a new batch job
export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { url } = await request.json()
    if (!url) return NextResponse.json({ error: "url is required" }, { status: 400 })

    const parsed = parseYouTubeURL(url)
    let videos: Array<{ videoId: string; title: string }> = []
    let jobType: string
    let metadata: Record<string, unknown> = {}

    if (parsed.type === "channel") {
      jobType = "channel"
      const id = parsed.channelId || parsed.channelHandle || ""
      const { channel, videos: channelVideos } = await getChannelVideos(id)
      videos = channelVideos.map((v) => ({ videoId: v.videoId, title: v.title }))
      metadata = { channelTitle: channel.title, channelId: channel.channelId }
    } else if (parsed.type === "playlist") {
      jobType = "playlist"
      const playlistInfo = await getPlaylistInfo(parsed.playlistId!)
      const playlistVideos = await getPlaylistVideos(parsed.playlistId!)
      videos = playlistVideos.map((v) => ({ videoId: v.videoId, title: v.title }))
      metadata = { playlistTitle: playlistInfo.title, playlistId: parsed.playlistId }
    } else if (parsed.type === "video") {
      jobType = "single"
      videos = [{ videoId: parsed.videoId!, title: "" }]
    } else {
      return NextResponse.json({ error: "Invalid YouTube URL" }, { status: 400 })
    }

    // Create the job
    const { data: job, error: jobError } = await supabase
      .from("processing_jobs")
      .insert({
        user_id: user.id,
        job_type: jobType,
        source_url: url,
        status: "pending",
        total_videos: videos.length,
        processed_videos: 0,
        failed_videos: 0,
        metadata,
      })
      .select()
      .single()

    if (jobError) throw new Error(jobError.message)

    // Create job items
    const items = videos.map((v) => ({
      job_id: job.id,
      youtube_video_id: v.videoId,
      title: v.title || null,
      status: "pending" as const,
    }))

    const { error: itemsError } = await supabase.from("job_items").insert(items)
    if (itemsError) throw new Error(itemsError.message)

    return NextResponse.json({ job, videoCount: videos.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create job"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

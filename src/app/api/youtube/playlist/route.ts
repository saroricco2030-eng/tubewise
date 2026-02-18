import { NextResponse } from "next/server"
import { getPlaylistInfo, getPlaylistVideos } from "@/lib/youtube/data-api"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { playlistId } = await request.json()
    if (!playlistId) {
      return NextResponse.json(
        { error: "playlistId is required" },
        { status: 400 }
      )
    }

    const playlist = await getPlaylistInfo(playlistId)
    const videos = await getPlaylistVideos(playlistId)

    return NextResponse.json({ playlist, videos, videoCount: videos.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch playlist"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

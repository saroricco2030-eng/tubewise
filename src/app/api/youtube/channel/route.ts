import { NextResponse } from "next/server"
import { getChannelVideos, getChannelInfo, resolveChannelHandle } from "@/lib/youtube/data-api"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { channelId, channelHandle } = await request.json()
    if (!channelId && !channelHandle) {
      return NextResponse.json(
        { error: "channelId or channelHandle is required" },
        { status: 400 }
      )
    }

    let resolvedId = channelId
    if (!resolvedId && channelHandle) {
      resolvedId = await resolveChannelHandle(channelHandle)
    }

    const { channel, videos } = await getChannelVideos(resolvedId)

    return NextResponse.json({ channel, videos, videoCount: videos.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch channel"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

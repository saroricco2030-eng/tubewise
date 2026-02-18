import type { YouTubeVideoMeta, YouTubeChannelMeta, YouTubePlaylistMeta } from "@/types/youtube"

const BASE_URL = "https://www.googleapis.com/youtube/v3"

function getApiKey(): string {
  const key = process.env.YOUTUBE_DATA_API_KEY
  if (!key) throw new Error("YouTube Data API key is not configured")
  return key
}

async function ytFetch<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${BASE_URL}/${endpoint}`)
  url.searchParams.set("key", getApiKey())
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v)
  }

  const res = await fetch(url.toString())
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw new Error(
      `YouTube API error: ${res.status} - ${error?.error?.message ?? res.statusText}`
    )
  }
  return res.json()
}

// Resolve @handle to channel ID
export async function resolveChannelHandle(handle: string): Promise<string> {
  const data = await ytFetch<YouTubeAPIResponse>("channels", {
    part: "id,contentDetails",
    forHandle: handle,
  })
  if (!data.items?.length) throw new Error(`Channel not found: @${handle}`)
  return data.items[0].id
}

// Get channel metadata
export async function getChannelInfo(channelId: string): Promise<YouTubeChannelMeta> {
  const data = await ytFetch<YouTubeAPIResponse>("channels", {
    part: "snippet,contentDetails,statistics",
    id: channelId,
  })
  if (!data.items?.length) throw new Error(`Channel not found: ${channelId}`)

  const item = data.items[0]
  return {
    channelId: item.id,
    title: item.snippet.title,
    description: item.snippet.description,
    thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
    uploadsPlaylistId: item.contentDetails.relatedPlaylists?.uploads ?? "",
    videoCount: parseInt(item.statistics?.videoCount ?? "0", 10),
  }
}

// Get playlist metadata
export async function getPlaylistInfo(playlistId: string): Promise<YouTubePlaylistMeta> {
  const data = await ytFetch<YouTubeAPIResponse>("playlists", {
    part: "snippet,contentDetails",
    id: playlistId,
  })
  if (!data.items?.length) throw new Error(`Playlist not found: ${playlistId}`)

  const item = data.items[0]
  return {
    playlistId: item.id,
    title: item.snippet.title,
    description: item.snippet.description,
    thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
    channelTitle: item.snippet.channelTitle ?? "",
    itemCount: item.contentDetails.itemCount ?? 0,
  }
}

// Get all videos from a playlist (auto-paginate)
export async function getPlaylistVideos(playlistId: string): Promise<YouTubeVideoMeta[]> {
  const videos: YouTubeVideoMeta[] = []
  let pageToken: string | undefined

  do {
    const params: Record<string, string> = {
      part: "snippet,contentDetails",
      playlistId,
      maxResults: "50",
    }
    if (pageToken) params.pageToken = pageToken

    const data = await ytFetch<YouTubeAPIResponse>("playlistItems", params)

    for (const item of data.items ?? []) {
      if (item.snippet.resourceId?.videoId) {
        videos.push({
          videoId: item.snippet.resourceId.videoId,
          title: item.snippet.title,
          description: item.snippet.description ?? "",
          thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
          channelTitle: item.snippet.channelTitle ?? "",
          channelId: item.snippet.channelId ?? "",
          publishedAt: item.snippet.publishedAt ?? "",
        })
      }
    }

    pageToken = data.nextPageToken
  } while (pageToken)

  return videos
}

// Get channel videos (via uploads playlist)
export async function getChannelVideos(
  channelIdOrHandle: string
): Promise<{ channel: YouTubeChannelMeta; videos: YouTubeVideoMeta[] }> {
  let channelId = channelIdOrHandle

  // Resolve handle if needed
  if (!channelId.startsWith("UC")) {
    channelId = await resolveChannelHandle(channelId)
  }

  const channel = await getChannelInfo(channelId)
  const videos = await getPlaylistVideos(channel.uploadsPlaylistId)

  return { channel, videos }
}

// Internal API response types
interface YouTubeAPIResponse {
  items?: YouTubeAPIItem[]
  nextPageToken?: string
  pageInfo?: { totalResults: number; resultsPerPage: number }
}

interface YouTubeAPIItem {
  id: string
  snippet: {
    title: string
    description: string
    thumbnails?: { medium?: { url: string } }
    channelTitle?: string
    channelId?: string
    publishedAt?: string
    resourceId?: { videoId: string }
  }
  contentDetails: {
    relatedPlaylists?: { uploads: string }
    itemCount?: number
    videoId?: string
  }
  statistics?: {
    videoCount?: string
  }
}

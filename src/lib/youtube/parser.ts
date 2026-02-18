import type { ParsedYouTubeURL } from "@/types/youtube"

const VIDEO_REGEX = [
  /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/,
  /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
]

const PLAYLIST_REGEX = /[?&]list=([a-zA-Z0-9_-]+)/

const CHANNEL_REGEX = [
  /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})/,
  /youtube\.com\/@([a-zA-Z0-9_.-]+)/,
  /youtube\.com\/c\/([a-zA-Z0-9_.-]+)/,
]

export function parseYouTubeURL(url: string): ParsedYouTubeURL {
  const trimmed = url.trim()

  // Check playlist first (can appear alongside video URLs)
  const playlistMatch = trimmed.match(PLAYLIST_REGEX)
  if (playlistMatch && !trimmed.match(/[?&]v=/)) {
    return {
      type: "playlist",
      playlistId: playlistMatch[1],
      originalUrl: trimmed,
    }
  }

  // Check video (may also contain playlist param)
  for (const regex of VIDEO_REGEX) {
    const match = trimmed.match(regex)
    if (match) {
      return {
        type: "video",
        videoId: match[1],
        playlistId: playlistMatch?.[1],
        originalUrl: trimmed,
      }
    }
  }

  // Check playlist with video param (prioritize playlist for batch)
  if (playlistMatch) {
    return {
      type: "playlist",
      playlistId: playlistMatch[1],
      originalUrl: trimmed,
    }
  }

  // Check channel
  for (const regex of CHANNEL_REGEX) {
    const match = trimmed.match(regex)
    if (match) {
      const isChannelId = match[1].startsWith("UC")
      return {
        type: "channel",
        channelId: isChannelId ? match[1] : undefined,
        channelHandle: isChannelId ? undefined : match[1],
        originalUrl: trimmed,
      }
    }
  }

  return { type: "unknown", originalUrl: trimmed }
}

export function extractVideoId(url: string): string | null {
  const parsed = parseYouTubeURL(url)
  return parsed.videoId ?? null
}

export function parseBulkUrls(text: string): ParsedYouTubeURL[] {
  return text
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(parseYouTubeURL)
}

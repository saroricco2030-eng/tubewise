import type { ParsedYouTubeURL } from "@/types/youtube"

/**
 * 영상 ID 로 보이지만 아닌 경로 조각.
 * `youtube.com/embed/videoseries?list=PL…` 는 YouTube 가 재생목록 임베드에 쓰는 공식 형태인데,
 * `videoseries` 가 정확히 11자라 영상 ID 정규식에 그대로 걸린다.
 * 라운드 1 에서 "영상을 먼저 본다" 로 순서를 바꾸면서 이 형태가 영상으로 분류되기 시작했다.
 */
const NON_VIDEO_PATH_SEGMENTS = new Set(["videoseries"])

const VIDEO_REGEX = [
  /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/v\/)([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
  /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
  /youtube\.com\/live\/([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
]

const PLAYLIST_REGEX = /[?&]list=([a-zA-Z0-9_-]+)/

const CHANNEL_REGEX = [
  /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})/,
  /youtube\.com\/@([a-zA-Z0-9_.-]+)/,
  /youtube\.com\/c\/([a-zA-Z0-9_.-]+)/,
]

export function parseYouTubeURL(url: string): ParsedYouTubeURL {
  const trimmed = url.trim()
  const playlistMatch = trimmed.match(PLAYLIST_REGEX)

  // 🔴 영상을 **먼저** 본다.
  //
  // 이전에는 재생목록을 먼저 보고 `[?&]v=` 가 없으면 재생목록으로 확정했다. 그런데
  // 영상 ID 를 `v=` 파라미터로 싣지 않는 형태가 넷이나 된다 — youtu.be/ID · embed/ID ·
  // v/ID · shorts/ID. 이 넷에 `?list=` 가 붙으면(YouTube 공유 시트가 실제로 붙인다)
  // 영상 한 편이 최대 500편짜리 배치 작업으로 분류됐다.
  //
  // 실측(2026-08-22): youtu.be·embed·shorts + list → 전부 playlist, watch?v=+list 만 video.
  // 영상 ID 가 경로에 있으면 그건 영상이다. 재생목록 정보는 함께 실어 보낸다.
  for (const regex of VIDEO_REGEX) {
    const match = trimmed.match(regex)
    if (match && !NON_VIDEO_PATH_SEGMENTS.has(match[1])) {
      return {
        type: "video",
        videoId: match[1],
        playlistId: playlistMatch?.[1],
        originalUrl: trimmed,
      }
    }
  }

  // 영상 ID 가 없는데 list 만 있으면 재생목록이다.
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

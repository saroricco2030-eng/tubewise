export type YouTubeURLType = "video" | "channel" | "playlist" | "unknown"

export interface ParsedYouTubeURL {
  type: YouTubeURLType
  videoId?: string
  channelId?: string
  channelHandle?: string
  playlistId?: string
  originalUrl: string
}

export interface YouTubeVideoMeta {
  videoId: string
  title: string
  description: string
  thumbnailUrl: string
  channelTitle: string
  channelId: string
  publishedAt: string
  duration?: string
}

export interface YouTubeChannelMeta {
  channelId: string
  title: string
  description: string
  thumbnailUrl: string
  uploadsPlaylistId: string
  videoCount: number
}

export interface YouTubePlaylistMeta {
  playlistId: string
  title: string
  description: string
  thumbnailUrl: string
  channelTitle: string
  itemCount: number
}

export interface SubtitleEntry {
  start: string
  dur: string
  text: string
}

export interface TranscriptResult {
  videoId: string
  language: string
  subtitles: SubtitleEntry[]
  fullText: string
}

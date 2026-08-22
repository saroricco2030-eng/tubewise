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
  /** 못 셌으면 null. 0 으로 채우면 작업 크기 상한이 조용히 통과한다. */
  videoCount: number | null
}

export interface YouTubePlaylistMeta {
  playlistId: string
  title: string
  description: string
  thumbnailUrl: string
  channelTitle: string
  itemCount: number
}

/**
 * 자막 한 조각. 라이브러리가 start/dur 를 **문자열**로 주기 때문에
 * 경계에서 한 번만 숫자로 바꾸고 그 뒤로는 숫자로만 다룬다.
 * 문자열과 숫자를 섞어 들고 다니면 `"12" + 1 === "121"` 같은 사고가 조용히 난다.
 */
export interface TimedSegment {
  startSeconds: number
  /**
   * 길이는 **없을 수 있다**. 우리는 시작점만 링크하므로 앵커에는 지장이 없지만,
   * 없는 것을 0 으로 채우면 "0초짜리 세그먼트" 라는 거짓이 저장된다.
   */
  durationSeconds: number | null
  text: string
}

export interface TranscriptResult {
  videoId: string
  language: string
  /** 요청 언어로 못 찾아 다른 언어로 떨어졌는가. 화면이 이 사실을 말해야 한다. */
  isLanguageFallback: boolean
  segments: TimedSegment[]
  fullText: string
  /** 각 줄 앞에 [초] 가 붙은 형태. 모델이 타임스탬프를 인용할 수 있게 한다. */
  timedText: string
  totalDurationSeconds: number
}

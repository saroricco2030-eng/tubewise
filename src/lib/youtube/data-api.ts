import "server-only"

import type {
  YouTubeVideoMeta,
  YouTubeChannelMeta,
  YouTubePlaylistMeta,
} from "@/types/youtube"

/**
 * YouTube Data API v3.
 *
 * 쿼터 (VERIFIED — developers.google.com/youtube/v3/getting-started, 2026-08-22):
 *   "a default quota allocation of 100 search.list calls, 100 videos.insert calls,
 *    and 10,000 units per day combined for all other endpoints"
 *   "a read operation that retrieves a list of resources … usually costs 1 unit"
 *
 * 즉 playlistItems.list 는 50개씩 1 unit. 하루 10,000 unit 은 대략 50만 영상 나열분이지만,
 * 프로젝트 하나를 여러 사용자가 공유하면 그 한도는 **전체 합산**이다.
 * 그래서 사용자별 키를 받을 수 있게 apiKey 를 인자로 올린다 —
 * Settings 화면이 원래 그렇게 약속하고 있었고, 코드만 그 약속을 지키지 않고 있었다.
 */

const BASE_URL = "https://www.googleapis.com/youtube/v3"
const PAGE_SIZE = 50

/**
 * 한 번의 작업이 큐에 넣을 수 있는 영상 수 상한.
 * 외부 표준이 아니라 제품 결정이다 — 대형 채널(수만 편)을 한 번에 받으면
 * 쿼터·요약 비용·브라우저 폴링 시간이 모두 사용자가 예상하지 못한 크기가 된다.
 */
export const MAX_VIDEOS_PER_JOB = 500

export class YouTubeQuotaError extends Error {
  constructor(detail: string) {
    super(`YouTube API quota or access problem: ${detail}`)
    this.name = "YouTubeQuotaError"
  }
}

export class JobTooLargeError extends Error {
  /** null = 개수를 세지 못했다. 0 이나 NaN 으로 뭉개면 "작다" 로 읽힌다. */
  readonly availableCount: number | null
  constructor(availableCount: number | null) {
    super(
      availableCount === null
        ? "Could not read this source's video count, so the per-job limit cannot be checked. " +
            "Pick a playlist or a narrower source."
        : `This source has ${availableCount} videos, above the ${MAX_VIDEOS_PER_JOB} per-job limit. ` +
            "Pick a playlist or a narrower source."
    )
    this.name = "JobTooLargeError"
    this.availableCount = availableCount
  }
}

/**
 * 개수 문자열을 숫자로. **셀 수 없으면 null** 이다.
 *
 * `Number.parseInt` 를 쓰지 않는 이유: 부분 파싱을 한다. `"1,234"` → 1, `"12abc"` → 12.
 * 여기서 나온 값이 작업 크기 상한을 판정하므로, 부분 파싱은 상한을 조용히 무력화한다.
 */
function parseCountOrNull(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const value = Number(raw)
  return Number.isInteger(value) && value >= 0 ? value : null
}

function resolveApiKey(userKey?: string | null): string {
  const key = userKey?.trim() || process.env.YOUTUBE_DATA_API_KEY
  if (!key) {
    throw new Error(
      "YouTube Data API key is not configured. Add one in Settings, or set YOUTUBE_DATA_API_KEY."
    )
  }
  return key
}

async function ytFetch<T>(
  endpoint: string,
  params: Record<string, string>,
  apiKey: string
): Promise<T> {
  const url = new URL(`${BASE_URL}/${endpoint}`)
  url.searchParams.set("key", apiKey)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)

  const res = await fetch(url.toString())
  if (res.ok) return res.json() as Promise<T>

  const body = (await res.json().catch(() => null)) as
    | { error?: { message?: string; errors?: Array<{ reason?: string }> } }
    | null
  const reason = body?.error?.errors?.[0]?.reason ?? ""
  const message = body?.error?.message ?? res.statusText

  // 쿼터 소진은 다른 실패와 사용자 행동이 다르다 — 기다리거나 키를 바꿔야 한다.
  if (res.status === 403 && (reason === "quotaExceeded" || reason === "dailyLimitExceeded")) {
    throw new YouTubeQuotaError(message)
  }
  throw new Error(`YouTube API error ${res.status}: ${message}`)
}

/** 파일 내부 전용. 유일한 외부 호출부였던 api/youtube/channel 라우트가 삭제됐다. */
async function resolveChannelHandle(handle: string, apiKey?: string | null): Promise<string> {
  const data = await ytFetch<YouTubeAPIResponse>(
    "channels",
    { part: "id", forHandle: handle },
    resolveApiKey(apiKey)
  )
  const id = data.items?.[0]?.id
  if (!id) throw new Error(`Channel not found: @${handle}`)
  return id
}

export async function getChannelInfo(
  channelId: string,
  apiKey?: string | null
): Promise<YouTubeChannelMeta> {
  const data = await ytFetch<YouTubeAPIResponse>(
    "channels",
    { part: "snippet,contentDetails,statistics", id: channelId },
    resolveApiKey(apiKey)
  )
  const item = data.items?.[0]
  if (!item) throw new Error(`Channel not found: ${channelId}`)

  const uploadsPlaylistId = item.contentDetails?.relatedPlaylists?.uploads
  if (!uploadsPlaylistId) {
    throw new Error(`Channel ${channelId} has no uploads playlist exposed by the API`)
  }

  return {
    channelId: item.id,
    title: item.snippet.title,
    description: item.snippet.description,
    thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
    uploadsPlaylistId,
    // 🔴 `parseInt(undefined ?? "0")` 은 0 이고, 응답이 "1,234" 같은 형식이면 1 이다.
    // 둘 다 MAX_VIDEOS_PER_JOB 가드를 조용히 통과한다 — 모르면 0 이라고 말하지 않는다.
    videoCount: parseCountOrNull(item.statistics?.videoCount),
  }
}

/**
 * 단일 영상 메타데이터. **키가 없으면 null 을 돌려준다** — 던지지 않는다.
 *
 * 이건 실패를 삼키는 것이 아니다: 단일 영상 추출은 원래 YouTube 키 없이도 동작해야 하고
 * (자막 경로가 키를 쓰지 않는다), 제목·썸네일은 있으면 좋은 부가 정보다.
 * 없을 때 무엇이 없는지는 호출부가 `null` 로 명확히 안다.
 */
export async function getVideoInfoOrNull(
  videoId: string,
  apiKey?: string | null
): Promise<YouTubeVideoMeta | null> {
  const key = apiKey?.trim() || process.env.YOUTUBE_DATA_API_KEY
  if (!key) return null

  const data = await ytFetch<YouTubeAPIResponse>(
    "videos",
    { part: "snippet", id: videoId },
    key
  )
  const item = data.items?.[0]
  if (!item) return null

  return {
    videoId: item.id,
    title: item.snippet.title,
    description: item.snippet.description ?? "",
    thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
    channelTitle: item.snippet.channelTitle ?? "",
    channelId: item.snippet.channelId ?? "",
    publishedAt: item.snippet.publishedAt ?? "",
  }
}

export async function getPlaylistInfo(
  playlistId: string,
  apiKey?: string | null
): Promise<YouTubePlaylistMeta> {
  const data = await ytFetch<YouTubeAPIResponse>(
    "playlists",
    { part: "snippet,contentDetails", id: playlistId },
    resolveApiKey(apiKey)
  )
  const item = data.items?.[0]
  if (!item) throw new Error(`Playlist not found: ${playlistId}`)

  return {
    playlistId: item.id,
    title: item.snippet.title,
    description: item.snippet.description,
    thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
    channelTitle: item.snippet.channelTitle ?? "",
    itemCount: item.contentDetails?.itemCount ?? 0,
  }
}

/**
 * 재생목록 전체 나열. 페이지네이션은 상한이 있어야 한다 —
 * 이전 구현은 `do { … } while (pageToken)` 로 끝을 정해두지 않아
 * 대형 채널 하나가 하루치 쿼터를 태우고 메모리에 수만 건을 쌓았다.
 */
export async function getPlaylistVideos(
  playlistId: string,
  apiKey?: string | null,
  limit: number = MAX_VIDEOS_PER_JOB
): Promise<{ videos: YouTubeVideoMeta[]; reachedLimit: boolean }> {
  const key = resolveApiKey(apiKey)
  const videos: YouTubeVideoMeta[] = []
  let pageToken: string | undefined

  do {
    const params: Record<string, string> = {
      part: "snippet",
      playlistId,
      maxResults: String(PAGE_SIZE),
    }
    if (pageToken) params.pageToken = pageToken

    const data = await ytFetch<YouTubeAPIResponse>("playlistItems", params, key)

    for (const item of data.items ?? []) {
      const videoId = item.snippet.resourceId?.videoId
      if (!videoId) continue
      videos.push({
        videoId,
        title: item.snippet.title,
        description: item.snippet.description ?? "",
        thumbnailUrl: item.snippet.thumbnails?.medium?.url ?? "",
        channelTitle: item.snippet.channelTitle ?? "",
        channelId: item.snippet.videoOwnerChannelId ?? item.snippet.channelId ?? "",
        publishedAt: item.snippet.publishedAt ?? "",
      })
      // `>= limit` 로 판정하면 정확히 limit 편인 재생목록도 "잘렸다" 가 된다.
      // 여기서는 더 담을 것이 남았는지를 모르므로, 상한에 닿으면 루프만 끊고
      // 실제 절단 여부는 다음 페이지 토큰의 존재로 판정한다(아래 반환문).
      if (videos.length >= limit) {
        return { videos, reachedLimit: Boolean(data.nextPageToken) }
      }
    }

    pageToken = data.nextPageToken
  } while (pageToken)

  return { videos, reachedLimit: false }
}

export async function getChannelVideos(
  channelIdOrHandle: string,
  apiKey?: string | null
): Promise<{ channel: YouTubeChannelMeta; videos: YouTubeVideoMeta[]; reachedLimit: boolean }> {
  const channelId = channelIdOrHandle.startsWith("UC")
    ? channelIdOrHandle
    : await resolveChannelHandle(channelIdOrHandle, apiKey)

  const channel = await getChannelInfo(channelId, apiKey)

  // 나열을 시작하기 전에 크기를 먼저 본다. 500편을 받고 나서 거절하면 쿼터만 태운 셈이다.
  // 개수를 모르면(null) 통과시키지 않는다. "확인된 작음" 과 "못 셈" 은 다르다.
  if (channel.videoCount === null || channel.videoCount > MAX_VIDEOS_PER_JOB) {
    throw new JobTooLargeError(channel.videoCount)
  }

  const { videos, reachedLimit } = await getPlaylistVideos(channel.uploadsPlaylistId, apiKey)
  return { channel, videos, reachedLimit }
}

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
    videoOwnerChannelId?: string
    publishedAt?: string
    resourceId?: { videoId: string }
  }
  contentDetails?: {
    relatedPlaylists?: { uploads: string }
    itemCount?: number
    videoId?: string
  }
  statistics?: { videoCount?: string }
}

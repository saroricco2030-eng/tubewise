import { getSubtitles } from "youtube-caption-extractor"

import type { TimedSegment, TranscriptResult } from "@/types/youtube"

/**
 * YouTube 자막 추출.
 *
 * ⚠️ 이 경로는 공식 API 가 아니다. YouTube Data API v3 에는 제3자가 임의 영상의 자막
 * 본문을 받아올 수 있는 엔드포인트가 없다(captions 리소스는 본인 소유 영상 또는 OAuth
 * 위임분만). 따라서 youtube-caption-extractor 는 비공개 캡션 엔드포인트를 사용한다.
 * 등급: CLAIMED — 개발자 문서·2차 자료 기준이며 YouTube ToS 원문 대조는 하지 않았다.
 * 상업적·대량 사용 전에 법무 검토가 필요하고, 엔드포인트는 예고 없이 바뀔 수 있다.
 *
 * 그래서 이 모듈의 실패는 조용해서는 안 된다. 무엇이 왜 실패했는지 호출부가 알아야
 * "자막이 없는 영상" 과 "차단당했다" 를 구분할 수 있다.
 */

export type TranscriptFailureReason = "no_captions" | "fetch_failed"

export class TranscriptError extends Error {
  readonly reason: TranscriptFailureReason
  readonly videoId: string
  readonly attempts: ReadonlyArray<{ language: string; error: string | null }>

  constructor(
    reason: TranscriptFailureReason,
    videoId: string,
    attempts: ReadonlyArray<{ language: string; error: string | null }>
  ) {
    const detail = attempts
      .map((a) => `${a.language || "auto"}: ${a.error ?? "empty"}`)
      .join(" | ")
    super(
      reason === "no_captions"
        ? `No captions published for video ${videoId} (tried ${detail})`
        : `Failed to reach YouTube caption endpoint for ${videoId} (${detail})`
    )
    this.name = "TranscriptError"
    this.reason = reason
    this.videoId = videoId
    this.attempts = attempts
  }
}

/** [초] 마커를 몇 초마다 찍을지. 촘촘하면 토큰을 먹고, 성기면 인용 위치가 흐려진다. */
const TIMESTAMP_MARKER_INTERVAL_SECONDS = 15

interface Attempt {
  language: string
  error: string | null
  segments: TimedSegment[]
}

/**
 * 자막 세그먼트의 start/dur 는 라이브러리가 문자열로 준다.
 *
 * 파싱 실패를 0 으로 떨어뜨리면 그 세그먼트가 영상 맨 앞으로 이동하고, 그 위치로
 * 근거 앵커가 잡힌다 — 사용자는 링크를 눌러 엉뚱한 지점을 보게 된다.
 * 이 모듈은 실패를 조용히 처리하지 않기로 했으므로 null 을 돌려주고, 호출부가 그 세그먼트를
 * 버린다. 세그먼트 하나를 잃는 것이 타임스탬프를 거짓말하는 것보다 낫다.
 */
function toSecondsOrNull(value: string | number | undefined): number | null {
  const parsed = typeof value === "number" ? value : Number.parseFloat(value ?? "")
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

async function attemptLanguage(videoId: string, language: string): Promise<Attempt> {
  try {
    const raw = await getSubtitles({ videoID: videoId, lang: language })
    const segments: TimedSegment[] = (raw ?? [])
      .map((entry) => {
        const startSeconds = toSecondsOrNull(entry.start)
        const text = (entry.text ?? "").trim()
        // 시각을 모르는 세그먼트는 근거 앵커로 쓸 수 없다. 0초로 위장하지 않고 버린다.
        if (startSeconds === null || text.length === 0) return null
        return {
          startSeconds,
          // 시작 시각과 달리 길이는 없어도 앵커가 성립한다(우리는 시작점만 링크한다).
          // 그래도 0 으로 채우면 "0초짜리 세그먼트" 라는 거짓 사실이 저장된다 — null 로 둔다.
          durationSeconds: toSecondsOrNull(entry.dur),
          text,
        }
      })
      .filter((segment): segment is TimedSegment => segment !== null)

    return { language, error: null, segments }
  } catch (error) {
    // 여기서 [] 를 반환하면 "자막이 없다" 와 "네트워크가 끊겼다" 가 같은 모양이 된다.
    // 오류 문구를 들고 올라간다.
    return {
      language,
      error: error instanceof Error ? error.message : String(error),
      segments: [],
    }
  }
}

export function buildTimedText(segments: TimedSegment[]): string {
  const lines: string[] = []
  let nextMarkerAt = 0

  for (const segment of segments) {
    if (segment.startSeconds >= nextMarkerAt) {
      lines.push(`\n[${Math.floor(segment.startSeconds)}] `)
      nextMarkerAt =
        Math.floor(segment.startSeconds / TIMESTAMP_MARKER_INTERVAL_SECONDS + 1) *
        TIMESTAMP_MARKER_INTERVAL_SECONDS
    }
    lines.push(segment.text + " ")
  }

  return lines.join("").trim()
}

export async function extractTranscript(
  videoId: string,
  preferredLanguage = "ko"
): Promise<TranscriptResult> {
  // 요청 언어 → 영어 → 자동생성(언어 미지정) 순서. 중복 시도는 건너뛴다.
  const order = [preferredLanguage, "en", ""].filter(
    (lang, index, all) => all.indexOf(lang) === index
  )

  const attempts: Attempt[] = []
  for (const language of order) {
    const attempt = await attemptLanguage(videoId, language)
    attempts.push(attempt)
    if (attempt.segments.length > 0) {
      return finalize(videoId, attempt, language !== preferredLanguage)
    }
  }

  // 한 번이라도 예외가 났으면 "자막 없음" 이 아니라 "가져오지 못함" 이다.
  const anyError = attempts.some((a) => a.error !== null)
  throw new TranscriptError(
    anyError ? "fetch_failed" : "no_captions",
    videoId,
    attempts.map(({ language, error }) => ({ language, error }))
  )
}

function finalize(videoId: string, attempt: Attempt, isFallback: boolean): TranscriptResult {
  const { segments } = attempt
  const last = segments[segments.length - 1]

  return {
    videoId,
    language: attempt.language || "auto",
    isLanguageFallback: isFallback,
    segments,
    fullText: segments.map((s) => s.text).join(" "),
    timedText: buildTimedText(segments),
    // 마지막 세그먼트 길이를 모르면 시작 시각까지만 센다 — 추정치를 더하지 않는다.
    totalDurationSeconds: last ? Math.ceil(last.startSeconds + (last.durationSeconds ?? 0)) : 0,
  }
}

/**
 * 단어 수. 공백 분리는 한국어·중국어·일본어에서 무의미하다 —
 * 공백이 거의 없어 문장 전체가 1단어로 세어진다. 문자 수를 함께 돌려준다.
 */
export function measureTranscript(fullText: string): {
  characterCount: number
  whitespaceTokenCount: number
} {
  const trimmed = fullText.trim()
  return {
    characterCount: trimmed.length,
    whitespaceTokenCount: trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length,
  }
}

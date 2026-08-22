import type { LearningCardDraft } from "./schemas"
import type { TimedSegment } from "@/types/youtube"

/** 반복이 극단적으로 많은 자막(자동생성 노이즈)에서 루프가 길어지지 않게 하는 상한. */
const MAX_QUOTE_OCCURRENCES = 64

/**
 * 근거 검증 — 순수 함수. I/O 없음.
 *
 * 왜 있는가: 모델이 만든 카드는 "그럴듯하지만 미묘하게 틀린" 형태로 실패한다.
 * 화면에서 사람이 잡아내려면 자막 어디서 왔는지를 볼 수 있어야 하고,
 * 그러려면 인용이 **자막에 실제로 존재하는지** 를 먼저 기계가 확인해야 한다.
 * 인용이 자막에 없으면 그 카드는 근거가 없는 것이고, 타임스탬프도 신뢰할 수 없다.
 *
 * 이 함수는 카드를 버리지 않는다. 등급만 매긴다 — 버리면 사용자는 무엇이 걸러졌는지
 * 모르고, 남은 것이 전부 검증된 것이라고 믿는다. 그 믿음이 정확히 위험하다.
 */

export type EvidenceVerdict = "verified" | "quote_not_found" | "timestamp_out_of_range"

export interface VerifiedCard extends LearningCardDraft {
  evidenceVerdict: EvidenceVerdict
  /** 인용이 자막에서 실제로 발견된 위치(초). 못 찾으면 null. */
  resolvedStartSeconds: number | null
}

export interface EvidenceReport {
  cards: VerifiedCard[]
  verifiedCount: number
  unverifiedCount: number
}

/**
 * 자막과 인용을 같은 모양으로 만든다.
 * 자동생성 자막은 줄바꿈·중복 공백·전각 공백이 섞이고, 모델은 그것들을 정규화해서 인용한다.
 * 정규화 없이 비교하면 실제로 존재하는 인용도 "없음" 으로 판정된다.
 */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[​-‍﻿]/g, "")
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim()
    .toLowerCase()
}

/**
 * 인용이 어느 세그먼트에서 시작하는지 찾는다.
 * 인용이 여러 세그먼트에 걸쳐 있을 수 있으므로 전체 텍스트에서 위치를 찾은 뒤
 * 그 문자 오프셋을 세그먼트 경계로 되돌린다.
 */
export function locateQuoteSeconds(
  quote: string,
  segments: TimedSegment[],
  /**
   * 모델이 적어 준 시각. 같은 문장이 영상에서 여러 번 나올 때 **어느 출현인지**를 고르는 데 쓴다.
   * 없으면 첫 출현을 쓴다.
   */
  hintSeconds?: number | null
): number | null {
  const needle = normalizeForMatch(quote)
  if (needle.length === 0) return null

  let cursor = 0
  const bounds: Array<{ start: number; end: number; seconds: number }> = []
  let haystack = ""

  for (const segment of segments) {
    const piece = normalizeForMatch(segment.text)
    if (piece.length === 0) continue
    const separator = haystack.length > 0 ? " " : ""
    haystack += separator + piece
    const start = cursor + separator.length
    cursor = start + piece.length
    bounds.push({ start, end: cursor, seconds: segment.startSeconds })
  }

  // 🔴 첫 출현만 보면 안 된다. 강의에서 같은 문장은 자주 반복된다("정리하면 …", "핵심은 …").
  // 첫 출현을 무조건 채택하면 모델이 120초를 가리켰는데 링크는 10초로 가고,
  // 그러고도 판정은 "근거 확인됨" 이 된다 — 검증이 오히려 잘못된 확신을 준다.
  const occurrences: number[] = []
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) {
    const hit = bounds.find((b) => index >= b.start && index < b.end)
    occurrences.push(hit ? hit.seconds : (bounds[0]?.seconds ?? 0))
    if (occurrences.length >= MAX_QUOTE_OCCURRENCES) break
  }

  if (occurrences.length === 0) return null
  if (occurrences.length === 1 || hintSeconds === undefined || hintSeconds === null) {
    return occurrences[0]
  }

  // 모델의 시각에 가장 가까운 출현. 동률이면 앞선 것.
  return occurrences.reduce((best, candidate) =>
    Math.abs(candidate - hintSeconds) < Math.abs(best - hintSeconds) ? candidate : best
  )
}

export function verifyCards(
  cards: LearningCardDraft[],
  segments: TimedSegment[],
  videoDurationSeconds: number | null
): EvidenceReport {
  const verified: VerifiedCard[] = cards.map((card) => {
    const resolved = locateQuoteSeconds(card.sourceQuote, segments, card.sourceStartSeconds)

    if (resolved === null) {
      return { ...card, evidenceVerdict: "quote_not_found", resolvedStartSeconds: null }
    }
    if (videoDurationSeconds !== null && card.sourceStartSeconds > videoDurationSeconds) {
      // 인용은 찾았는데 모델이 적은 타임스탬프가 영상 밖이다.
      // 인용 위치를 신뢰하고 타임스탬프를 교정하되, 그 사실을 숨기지 않는다.
      return { ...card, evidenceVerdict: "timestamp_out_of_range", resolvedStartSeconds: resolved }
    }
    return { ...card, evidenceVerdict: "verified", resolvedStartSeconds: resolved }
  })

  const verifiedCount = verified.filter((c) => c.evidenceVerdict === "verified").length
  return {
    cards: verified,
    verifiedCount,
    unverifiedCount: verified.length - verifiedCount,
  }
}

/** 카드가 실제로 사용할 타임스탬프. 자막에서 찾은 위치가 모델의 주장보다 우선한다. */
export function effectiveStartSeconds(card: VerifiedCard): number {
  return card.resolvedStartSeconds ?? card.sourceStartSeconds
}

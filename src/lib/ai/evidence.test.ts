import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { locateQuoteSeconds, normalizeForMatch, verifyCards } from "./evidence.ts"
import type { LearningCardDraft } from "./schemas.ts"
import type { TimedSegment } from "../../types/youtube.ts"

const SEGMENTS: TimedSegment[] = [
  { startSeconds: 0, durationSeconds: 5, text: "오늘은 간격 반복에 대해" },
  { startSeconds: 5, durationSeconds: 5, text: "이야기해 보겠습니다." },
  { startSeconds: 10, durationSeconds: 6, text: "핵심은 잊기 직전에 다시 보는 것입니다" },
  { startSeconds: 16, durationSeconds: 4, text: "그래야 기억이 오래 남습니다" },
]

function card(overrides: Partial<LearningCardDraft> = {}): LearningCardDraft {
  return {
    question: "간격 반복의 핵심은?",
    answer: "잊기 직전에 다시 보는 것",
    sourceQuote: "핵심은 잊기 직전에 다시 보는 것입니다",
    sourceStartSeconds: 10,
    bloomLevel: "understand",
    ...overrides,
  }
}

describe("normalizeForMatch", () => {
  test("공백을 하나로 접는다", () => {
    assert.equal(normalizeForMatch("가   나\n다"), "가 나 다")
  })

  test("굽은 따옴표를 곧은 것으로 맞춘다", () => {
    // 모델은 자막의 따옴표를 정규화해서 인용한다. 맞춰주지 않으면 존재하는 인용도 못 찾는다.
    assert.equal(normalizeForMatch("“hi” ‘there’"), '"hi" \'there\'')
  })

  test("제로폭 문자를 제거한다", () => {
    assert.equal(normalizeForMatch("a​b"), "ab")
  })
})

describe("locateQuoteSeconds", () => {
  test("한 세그먼트 안의 인용을 찾는다", () => {
    assert.equal(locateQuoteSeconds("핵심은 잊기 직전에", SEGMENTS), 10)
  })

  test("세그먼트를 걸치는 인용도 시작 지점을 찾는다", () => {
    assert.equal(locateQuoteSeconds("이야기해 보겠습니다. 핵심은", SEGMENTS), 5)
  })

  test("공백·줄바꿈이 달라도 찾는다", () => {
    assert.equal(locateQuoteSeconds("오늘은   간격\n반복에", SEGMENTS), 0)
  })

  test("자막에 없는 인용은 null", () => {
    assert.equal(locateQuoteSeconds("존재하지 않는 문장입니다", SEGMENTS), null)
  })

  test("빈 인용은 null — 빈 문자열은 어디에나 있다", () => {
    assert.equal(locateQuoteSeconds("", SEGMENTS), null)
    assert.equal(locateQuoteSeconds("   ", SEGMENTS), null)
  })
})

describe("verifyCards", () => {
  test("자막에 있는 인용은 verified", () => {
    const report = verifyCards([card()], SEGMENTS, 20)
    assert.equal(report.cards[0].evidenceVerdict, "verified")
    assert.equal(report.cards[0].resolvedStartSeconds, 10)
    assert.equal(report.verifiedCount, 1)
    assert.equal(report.unverifiedCount, 0)
  })

  test("자막에 없는 인용은 quote_not_found — 그리고 버려지지 않는다", () => {
    const report = verifyCards([card({ sourceQuote: "제가 지어낸 문장입니다" })], SEGMENTS, 20)
    assert.equal(report.cards.length, 1, "카드를 버리면 사용자가 무엇이 걸러졌는지 모른다")
    assert.equal(report.cards[0].evidenceVerdict, "quote_not_found")
    assert.equal(report.cards[0].resolvedStartSeconds, null)
    assert.equal(report.unverifiedCount, 1)
  })

  test("타임스탬프가 영상 밖이면 표시하고 자막 위치로 교정한다", () => {
    const report = verifyCards([card({ sourceStartSeconds: 9_999 })], SEGMENTS, 20)
    assert.equal(report.cards[0].evidenceVerdict, "timestamp_out_of_range")
    assert.equal(report.cards[0].resolvedStartSeconds, 10, "인용 위치를 신뢰해야 한다")
  })

  test("영상 길이를 모르면 타임스탬프를 문제 삼지 않는다", () => {
    const report = verifyCards([card({ sourceStartSeconds: 9_999 })], SEGMENTS, null)
    assert.equal(report.cards[0].evidenceVerdict, "verified")
  })

  test("빈 입력은 빈 보고서", () => {
    const report = verifyCards([], SEGMENTS, 20)
    assert.deepEqual(report, { cards: [], verifiedCount: 0, unverifiedCount: 0 })
  })
})

describe("locateQuoteSeconds — hintSeconds (라운드 1 이 주장했지만 테스트가 0개였다)", () => {
  // 같은 문장이 여러 번 나오는 자막. 강의에서 흔하다("정리하면 …", "핵심은 …").
  const REPEATED: TimedSegment[] = [
    { startSeconds: 0, durationSeconds: 4, text: "핵심은 간격입니다" },
    { startSeconds: 30, durationSeconds: 4, text: "다른 이야기를 해 봅시다" },
    { startSeconds: 120, durationSeconds: 4, text: "핵심은 간격입니다" },
    { startSeconds: 300, durationSeconds: 4, text: "핵심은 간격입니다" },
  ]

  test("힌트가 없으면 첫 출현", () => {
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED), 0)
  })

  test("힌트에 가장 가까운 출현을 고른다 — 첫 출현이 아니다", () => {
    // 🔴 이 단언이 이 파일의 존재 이유다. 첫 출현만 보면 모델이 120초를 가리켰는데
    // 링크는 0초로 가고, 그러고도 판정은 "근거 확인됨" 이 된다.
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, 118), 120)
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, 290), 300)
  })

  test("힌트가 마지막 출현보다 뒤여도 가장 가까운 것을 고른다", () => {
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, 9_999), 300)
  })

  test("동률이면 앞선 출현", () => {
    // 0 과 120 의 정확한 중간. 뒤엣것으로 밀리면 안 된다.
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, 60), 0)
  })

  test("null 힌트는 힌트 없음과 같다 — undefined 와 갈리지 않는다", () => {
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, null), 0)
    assert.equal(locateQuoteSeconds("핵심은 간격입니다", REPEATED, undefined), 0)
  })

  test("출현이 하나뿐이면 힌트가 결과를 바꾸지 않는다", () => {
    assert.equal(locateQuoteSeconds("다른 이야기를", REPEATED, 9_999), 30)
  })
})

import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { buildTimedText, measureTranscript } from "./transcript.ts"
import type { TimedSegment } from "../../types/youtube.ts"

/**
 * buildTimedText 가 만드는 [초] 마커에 두 가지가 통째로 의존한다:
 *   · prompts.ts 의 지시문 3번 — "인용 직전에 나온 [초] 표시의 숫자를 쓴다"
 *   · evidence.ts 의 타임스탬프 교정
 * 마커 간격 산술이 틀리면 근거 검증이 조용히 어긋나는데, 테스트가 없었다.
 */

function seg(startSeconds: number, text: string, durationSeconds = 3): TimedSegment {
  return { startSeconds, durationSeconds, text }
}

describe("buildTimedText", () => {
  test("첫 세그먼트 앞에 [0] 마커가 붙는다", () => {
    const out = buildTimedText([seg(0, "안녕하세요")])
    assert.ok(out.startsWith("[0]"), out.slice(0, 20))
    assert.ok(out.includes("안녕하세요"))
  })

  test("15초 간격으로만 마커를 찍는다 — 매 세그먼트가 아니다", () => {
    const out = buildTimedText([seg(0, "가"), seg(3, "나"), seg(7, "다"), seg(11, "라")])
    const markers = out.match(/\[\d+\]/g) ?? []
    assert.deepEqual(markers, ["[0]"], `마커가 과도하다: ${markers.join(" ")}`)
  })

  test("15초를 넘어가면 새 마커가 붙는다", () => {
    const out = buildTimedText([seg(0, "가"), seg(16, "나"), seg(31, "다")])
    assert.deepEqual(out.match(/\[\d+\]/g), ["[0]", "[16]", "[31]"])
  })

  test("마커 값은 세그먼트의 실제 시작 초다 — 15의 배수로 반올림하지 않는다", () => {
    // 모델이 이 숫자를 그대로 인용하므로, 반올림하면 근거 링크가 어긋난다.
    const out = buildTimedText([seg(0, "가"), seg(47, "나")])
    assert.ok(out.includes("[47]"), out)
  })

  test("소수점 시작 시각은 내림한다", () => {
    assert.ok(buildTimedText([seg(12.7, "가")]).includes("[12]"))
  })

  test("긴 공백 뒤 세그먼트도 마커를 얻는다", () => {
    // 마커 간격 계산이 누적이 아니라 절대 시각 기준인지 확인한다.
    const out = buildTimedText([seg(0, "가"), seg(600, "나")])
    assert.deepEqual(out.match(/\[\d+\]/g), ["[0]", "[600]"])
  })

  test("빈 목록은 빈 문자열", () => {
    assert.equal(buildTimedText([]), "")
  })
})

describe("measureTranscript", () => {
  test("공백 없는 한국어 자막에서 문자 수가 분량을 대표한다", () => {
    // 공백 분리 토큰 수만 보면 이 문장은 1단어다 — 분량 판단에 쓸 수 없다.
    const korean = "간격반복은잊기직전에다시보는방법입니다"
    const measured = measureTranscript(korean)
    assert.equal(measured.whitespaceTokenCount, 1)
    assert.equal(measured.characterCount, korean.length)
  })

  test("영어는 두 값이 모두 의미를 갖는다", () => {
    const measured = measureTranscript("spaced repetition works")
    assert.equal(measured.whitespaceTokenCount, 3)
    assert.equal(measured.characterCount, 23)
  })

  test("빈 문자열은 0/0 — 1 이 아니다", () => {
    // split(/\s+/) 은 빈 문자열에서 [""] 를 돌려주므로 그대로 세면 1이 된다.
    assert.deepEqual(measureTranscript(""), { characterCount: 0, whitespaceTokenCount: 0 })
    assert.deepEqual(measureTranscript("   \n  "), { characterCount: 0, whitespaceTokenCount: 0 })
  })
})

describe("세그먼트 정합 — 시각을 모르는 조각은 버린다", () => {
  test("buildTimedText 는 실제 시작 초를 마커로 쓴다 (0 으로 위장하지 않는다)", () => {
    // 길이(durationSeconds)를 몰라도 마커는 시작 시각으로 성립한다.
    const withoutDuration: TimedSegment[] = [
      { startSeconds: 42, durationSeconds: null, text: "길이를 모르는 조각" },
    ]
    assert.match(buildTimedText(withoutDuration), /\[42\]/)
  })

  test("빈 텍스트 세그먼트는 마커만 남기지 않는다", () => {
    // 텍스트가 없는 마커는 근거로 쓸 수 없다 — 링크가 아무것도 가리키지 않는다.
    const text = buildTimedText([
      { startSeconds: 0, durationSeconds: 3, text: "" },
      { startSeconds: 3, durationSeconds: 3, text: "실제 내용" },
    ])
    assert.match(text, /실제 내용/)
    assert.doesNotMatch(text, /\[0\]\s*\[3\]/)
  })
})

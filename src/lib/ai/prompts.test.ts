import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { buildExtractionPrompt, MAX_TRANSCRIPT_CHARS, prepareTranscript } from "./prompts.ts"

describe("buildExtractionPrompt — 치환 패턴 오염 회귀", () => {
  /**
   * 이전 구현은 `template.replace("{transcript}", trimmed)` 였다.
   * `String.prototype.replace` 는 **치환 문자열** 안의 `$&` `$'` `` $` `` `$1` 을
   * 특수 패턴으로 해석한다. 자막에 `$` 가 들어오면 내용이 조용히 뒤바뀐다.
   * 이 테스트는 그 형태로 되돌아가는 것을 막는다.
   */
  const HOSTILE = [
    "가격은 $& 입니다",
    "정규식에서 $' 는 뒤쪽을 뜻합니다",
    "백틱 달러: $` 주의",
    "캡처 그룹 $1 과 $2",
    "$$ 이중 달러",
  ]

  for (const payload of HOSTILE) {
    test(`자막의 "${payload.slice(0, 14)}" 가 원문 그대로 남는다`, () => {
      const prompt = buildExtractionPrompt("테스트 강의", payload)
      assert.ok(prompt.includes(payload), `치환 패턴이 해석됐다:\n${prompt.slice(-200)}`)
    })

    test(`제목의 "${payload.slice(0, 14)}" 도 원문 그대로 남는다`, () => {
      const prompt = buildExtractionPrompt(payload, "평범한 자막")
      assert.ok(prompt.includes(`영상 제목: ${payload}`), "제목이 치환 패턴으로 해석됐다")
    })
  }

  test("제목과 자막이 둘 다 들어간다", () => {
    const prompt = buildExtractionPrompt("리액트 훅 입문", "[0] 안녕하세요")
    assert.ok(prompt.includes("영상 제목: 리액트 훅 입문"))
    assert.ok(prompt.includes("[0] 안녕하세요"))
  })
})

describe("prepareTranscript — 절단", () => {
  test("상한 이내면 손대지 않는다", () => {
    const text = "짧은 자막"
    const prepared = prepareTranscript(text)
    assert.equal(prepared.text, text)
    assert.equal(prepared.wasTruncated, false)
    assert.equal(prepared.originalCharacterCount, text.length)
  })

  test("상한을 넘으면 자르고 **잘렸다고 표시한다**", () => {
    const text = "가 ".repeat(MAX_TRANSCRIPT_CHARS)
    const prepared = prepareTranscript(text)

    assert.equal(prepared.wasTruncated, true)
    assert.equal(prepared.originalCharacterCount, text.length)
    // 조용한 절단은 "전부 분석함" 으로 읽힌다. 모델과 사용자 양쪽이 알아야 한다.
    assert.ok(prepared.text.includes("여기까지만 포함"), "절단 사실이 본문에 없다")
  })

  test("단어 중간에서 끊지 않는다", () => {
    // 안내문 리터럴("\n\n[")로 본문을 잘라내던 형태는 문구만 다듬어도 깨졌다.
    // 계약은 "본문에 잘린 단어가 없다" 이므로 그것만 검사한다.
    const text = "abcdefgh ".repeat(MAX_TRANSCRIPT_CHARS / 4)
    const prepared = prepareTranscript(text)
    assert.equal(prepared.wasTruncated, true)
    const fragments = prepared.text.match(/[a-z]+/g) ?? []
    const broken = fragments.filter((fragment) => fragment !== "abcdefgh")
    assert.deepEqual(broken, [], `잘린 단어가 남았다: ${broken.slice(0, 3).join(", ")}`)
  })

  test("공백이 없는 자막(한국어·중국어·일본어)도 상한에서 자른다", () => {
    // 하드컷 분기 — 절단 지점 근처에 공백이 없을 때만 탄다.
    // 이 앱의 주 입력이 정확히 그 형태인데 커버되지 않고 있었다.
    const prepared = prepareTranscript("가".repeat(MAX_TRANSCRIPT_CHARS + 1_000))
    assert.equal(prepared.wasTruncated, true)
    assert.equal(prepared.originalCharacterCount, MAX_TRANSCRIPT_CHARS + 1_000)

    const body = prepared.text.slice(0, prepared.text.indexOf("\n\n"))
    assert.equal(body.length, MAX_TRANSCRIPT_CHARS, "하드컷이 상한을 지키지 않았다")
  })
})

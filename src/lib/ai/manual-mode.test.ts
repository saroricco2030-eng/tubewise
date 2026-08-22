import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { buildManualPromptPackage, ManualResultParseError, parseManualResult } from "./manual-mode.ts"

/**
 * 수동 모드 파서.
 *
 * 이 모듈의 존재 이유는 "조용한 폴백을 없앤 것" 이다 — 예전에는 파싱 실패 시
 * `{ title: "", summary: rawText.slice(0,500) }` 를 돌려줘, 제목 없는 500자가
 * 성공한 요약과 같은 모양으로 지식베이스에 들어앉았다.
 * 그 계약을 고정하는 검사가 하나도 없었다.
 */

const VALID = {
  title: "간격 반복 입문",
  summary: "간격 반복은 잊기 직전에 다시 보는 방법입니다. 그래야 기억이 오래 남습니다.",
  keyPoints: ["잊기 직전에 본다", "간격은 점점 늘린다", "인출이 핵심이다"],
  knowHow: [{ title: "시작하기", description: "하루 20장으로 시작한다", steps: ["앱 설치", "카드 생성"] }],
  actionItems: ["오늘 20장 만들기"],
  suggestedTags: ["학습법"],
  cards: [
    {
      question: "간격 반복의 핵심은?",
      answer: "잊기 직전에 다시 보는 것",
      sourceQuote: "핵심은 잊기 직전에 다시 보는 것입니다",
      sourceStartSeconds: 10,
      bloomLevel: "understand" as const,
    },
    {
      question: "간격은 어떻게 변하는가?",
      answer: "성공할수록 길어진다",
      sourceQuote: "간격은 점점 늘어납니다",
      sourceStartSeconds: 30,
      bloomLevel: "remember" as const,
    },
    {
      question: "왜 인출이 중요한가?",
      answer: "떠올리는 행위가 기억을 만든다",
      sourceQuote: "떠올리는 그 순간이 기억을 만듭니다",
      sourceStartSeconds: 50,
      bloomLevel: "understand" as const,
    },
    {
      question: "하루에 몇 장으로 시작하나?",
      answer: "20장",
      sourceQuote: "하루 20장으로 시작합니다",
      sourceStartSeconds: 70,
      bloomLevel: "apply" as const,
    },
  ],
}

describe("parseManualResult — 성공 경로", () => {
  test("맨 JSON 을 읽는다", () => {
    const parsed = parseManualResult(JSON.stringify(VALID))
    assert.equal(parsed.title, VALID.title)
    assert.equal(parsed.cards.length, 4)
  })

  test("코드펜스로 감싼 JSON 도 읽는다", () => {
    const parsed = parseManualResult("```json\n" + JSON.stringify(VALID) + "\n```")
    assert.equal(parsed.title, VALID.title)
  })

  test("앞뒤에 설명이 붙어 있어도 객체만 뽑는다", () => {
    const raw = `요청하신 결과입니다:\n\n${JSON.stringify(VALID)}\n\n도움이 되었길 바랍니다.`
    assert.equal(parseManualResult(raw).title, VALID.title)
  })
})

describe("parseManualResult — 실패는 결과가 되지 않는다", () => {
  test("빈 입력", () => {
    assert.throws(() => parseManualResult(""), ManualResultParseError)
    assert.throws(() => parseManualResult("   \n  "), ManualResultParseError)
  })

  test("JSON 객체가 없는 산문", () => {
    assert.throws(
      () => parseManualResult("죄송합니다, 자막을 분석할 수 없었습니다."),
      /JSON 객체를 찾지 못했습니다/
    )
  })

  test("JSON 문법 오류", () => {
    assert.throws(() => parseManualResult('{ "title": "x", }'), /JSON 문법 오류/)
  })

  test("스키마 불일치 — 어느 필드가 왜 틀렸는지 말한다", () => {
    const missingCards = { ...VALID, cards: [] }
    try {
      parseManualResult(JSON.stringify(missingCards))
      assert.fail("던졌어야 한다")
    } catch (error) {
      assert.ok(error instanceof ManualResultParseError)
      // "실패했습니다" 만으로는 사용자가 고칠 수 없다.
      assert.match(error.message, /형식이 스키마와 다릅니다/)
      assert.match(error.message, /cards/)
    }
  })

  test("필수 필드가 빠지면 통과하지 않는다", () => {
    const { title, ...withoutTitle } = VALID
    void title
    assert.throws(() => parseManualResult(JSON.stringify(withoutTitle)), ManualResultParseError)
  })

  test("Bloom 수준이 정의된 값이 아니면 거부한다", () => {
    const bad = {
      ...VALID,
      cards: [{ ...VALID.cards[0], bloomLevel: "evaluate" }, ...VALID.cards.slice(1)],
    }
    assert.throws(() => parseManualResult(JSON.stringify(bad)), ManualResultParseError)
  })
})

describe("buildManualPromptPackage", () => {
  test("프롬프트와 함께 절단 여부를 함께 돌려준다", () => {
    const pkg = buildManualPromptPackage("테스트 강의", "[0] 짧은 자막")
    assert.equal(pkg.videoTitle, "테스트 강의")
    assert.equal(pkg.wasTranscriptTruncated, false)
    assert.ok(pkg.prompt.includes("[0] 짧은 자막"))
    // 수동 경로에는 structured outputs 가 없으므로 여기서만 출력 형식을 지시한다.
    assert.ok(pkg.prompt.includes("출력 형식"))
    assert.ok(pkg.prompt.includes("sourceStartSeconds"))
  })

  test("원본 길이를 보고한다 — 잘린 뒤 길이가 아니라", () => {
    const long = "가".repeat(300_000)
    const pkg = buildManualPromptPackage("긴 강의", long)
    assert.equal(pkg.transcriptCharacterCount, 300_000)
    assert.equal(pkg.wasTranscriptTruncated, true)
  })
})

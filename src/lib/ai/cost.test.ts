import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { currentRate, estimateCost, formatUsd, type ModelRate } from "./cost.ts"

const RATE: ModelRate = { inputPerMillionUsd: 5, outputPerMillionUsd: 25 }

describe("estimateCost", () => {
  test("100만 토큰이면 단가 그대로", () => {
    const estimate = estimateCost(1_000_000, 0, RATE)
    assert.equal(estimate.estimatedUsd, 5)
  })

  test("입력과 출력을 각각의 단가로 더한다", () => {
    const estimate = estimateCost(1_000_000, 1_000_000, RATE)
    assert.equal(estimate.estimatedUsd, 30)
  })

  test("출력 단가가 입력보다 비싸다는 관계가 반영된다", () => {
    const inputHeavy = estimateCost(100_000, 0, RATE).estimatedUsd
    const outputHeavy = estimateCost(0, 100_000, RATE).estimatedUsd
    assert.ok(outputHeavy > inputHeavy)
  })

  test("0 토큰이면 0", () => {
    assert.equal(estimateCost(0, 0, RATE).estimatedUsd, 0)
  })

  test("단가 기준일을 함께 돌려준다 — 언제 기준인지 모르면 금액은 의미가 없다", () => {
    assert.match(estimateCost(1, 1, RATE).rateSourceDate, /^\d{4}-\d{2}-\d{2}$/)
  })

  test("음수·NaN 은 조용히 0 이 되지 않고 던진다", () => {
    assert.throws(() => estimateCost(-1, 0, RATE), RangeError)
    assert.throws(() => estimateCost(0, Number.NaN, RATE), RangeError)
  })
})

describe("formatUsd", () => {
  test("아주 작은 금액을 0 으로 보여주지 않는다 — 0 은 무료로 읽힌다", () => {
    assert.equal(formatUsd(0.0004), "<$0.01")
    assert.equal(formatUsd(0), "$0")
  })

  test("일반 금액은 소수 둘째 자리", () => {
    assert.equal(formatUsd(1.239), "$1.24")
    assert.equal(formatUsd(12), "$12.00")
  })
})

describe("환경변수 단가 오버라이드 — 커버리지 0 이었던 경로", () => {
  function withEnv(input: string | undefined, output: string | undefined, fn: () => void) {
    const before = {
      i: process.env.ANTHROPIC_INPUT_USD_PER_MTOK,
      o: process.env.ANTHROPIC_OUTPUT_USD_PER_MTOK,
    }
    if (input === undefined) delete process.env.ANTHROPIC_INPUT_USD_PER_MTOK
    else process.env.ANTHROPIC_INPUT_USD_PER_MTOK = input
    if (output === undefined) delete process.env.ANTHROPIC_OUTPUT_USD_PER_MTOK
    else process.env.ANTHROPIC_OUTPUT_USD_PER_MTOK = output
    try {
      fn()
    } finally {
      if (before.i === undefined) delete process.env.ANTHROPIC_INPUT_USD_PER_MTOK
      else process.env.ANTHROPIC_INPUT_USD_PER_MTOK = before.i
      if (before.o === undefined) delete process.env.ANTHROPIC_OUTPUT_USD_PER_MTOK
      else process.env.ANTHROPIC_OUTPUT_USD_PER_MTOK = before.o
    }
  }

  test("환경변수가 없으면 기본 단가", () => {
    withEnv(undefined, undefined, () => {
      const rate = currentRate()
      assert.equal(rate.inputPerMillionUsd, 5)
      assert.equal(rate.outputPerMillionUsd, 25)
    })
  })

  test("환경변수가 있으면 그 값을 쓴다", () => {
    withEnv("3", "15", () => {
      const rate = currentRate()
      assert.equal(rate.inputPerMillionUsd, 3)
      assert.equal(rate.outputPerMillionUsd, 15)
    })
  })

  test("깨진 값은 0 으로 떨어지지 않고 기본 단가로 돌아간다", () => {
    // 0 으로 떨어지면 화면이 "무료" 라고 말한다 — 가장 나쁜 방향으로 틀린다.
    for (const broken of ["", "abc", "-5", "NaN"]) {
      withEnv(broken, broken, () => {
        const rate = currentRate()
        assert.equal(rate.inputPerMillionUsd, 5, `깨진 값 ${JSON.stringify(broken)} 가 통과했다`)
      })
    }
  })

  test("부분 파싱되는 오타도 거부한다", () => {
    // Number.parseFloat("5,5") === 5 다. 오타가 조용히 채택되면 청구서로 돌아온다.
    for (const typo of ["5,5", "3 USD", "5px", "1e"]) {
      withEnv(typo, "25", () => {
        assert.equal(
          currentRate().inputPerMillionUsd,
          5,
          `부분 파싱된 값 ${JSON.stringify(typo)} 가 채택됐다`
        )
      })
    }
  })
})

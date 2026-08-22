import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { isLeech, planQueue, resolveDayStart } from "./queue.ts"

describe("planQueue — 신규 카드 유입 제어", () => {
  test("아직 아무것도 안 했으면 상한과 배치 중 작은 쪽", () => {
    assert.equal(
      planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: 0, batchSize: 20 }).newCardsAllowed,
      20
    )
    assert.equal(
      planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: 0, batchSize: 5 }).newCardsAllowed,
      5
    )
  })

  test("오늘 이미 시작한 만큼 줄어든다", () => {
    assert.equal(
      planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: 18, batchSize: 20 }).newCardsAllowed,
      2
    )
  })

  test("상한을 넘겼어도 음수가 되지 않는다", () => {
    // 상한을 낮추면 이미 시작한 수가 상한을 넘을 수 있다.
    const plan = planQueue({ dailyNewCardLimit: 5, newCardsStartedToday: 40, batchSize: 20 })
    assert.equal(plan.newCardsAllowed, 0)
  })

  test("상한 0 은 신규를 완전히 막는다", () => {
    assert.equal(
      planQueue({ dailyNewCardLimit: 0, newCardsStartedToday: 0, batchSize: 20 }).newCardsAllowed,
      0
    )
  })

  test("만기 복습에는 일일 상한이 걸리지 않는다", () => {
    // 밀린 복습을 더 미루면 부채만 쌓인다. 배치 크기로만 제한한다.
    const plan = planQueue({ dailyNewCardLimit: 0, newCardsStartedToday: 999, batchSize: 20 })
    assert.equal(plan.dueCardsAllowed, 20)
  })

  test("깨진 입력은 조용히 보정되지 않는다", () => {
    assert.throws(
      () => planQueue({ dailyNewCardLimit: -1, newCardsStartedToday: 0, batchSize: 20 }),
      RangeError
    )
    assert.throws(
      () => planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: 0, batchSize: 0 }),
      RangeError
    )
  })
})

describe("resolveDayStart — 로컬 하루 경계", () => {
  const now = new Date("2026-08-22T03:00:00.000Z") // KST 12:00

  test("합리적인 클라이언트 값은 그대로 쓴다", () => {
    const kstMidnight = "2026-08-21T15:00:00.000Z" // KST 2026-08-22 00:00
    assert.equal(resolveDayStart(kstMidnight, now).toISOString(), kstMidnight)
  })

  test("미래 시각은 신뢰하지 않고 UTC 자정으로 떨어진다", () => {
    const future = "2026-08-22T09:00:00.000Z"
    assert.equal(resolveDayStart(future, now).toISOString(), "2026-08-22T00:00:00.000Z")
  })

  test("26시간보다 오래된 값도 거부한다", () => {
    const tooOld = "2026-08-20T00:00:00.000Z"
    assert.equal(resolveDayStart(tooOld, now).toISOString(), "2026-08-22T00:00:00.000Z")
  })

  test("없거나 깨진 값은 UTC 자정", () => {
    assert.equal(resolveDayStart(null, now).toISOString(), "2026-08-22T00:00:00.000Z")
    assert.equal(resolveDayStart("not-a-date", now).toISOString(), "2026-08-22T00:00:00.000Z")
  })
})

describe("isLeech", () => {
  test("임계 도달 시점부터 참", () => {
    assert.equal(isLeech(7, 8), false)
    assert.equal(isLeech(8, 8), true)
    assert.equal(isLeech(9, 8), true)
  })

  test("임계값이 바뀌면 판정도 바뀐다 (상수가 아니라 설정이다)", () => {
    assert.equal(isLeech(3, 8), false)
    assert.equal(isLeech(3, 3), true)
  })

  test("깨진 입력은 던진다", () => {
    assert.throws(() => isLeech(-1, 8), RangeError)
    assert.throws(() => isLeech(3, 0), RangeError)
  })
})

describe("미커버였던 경계 — 전수검수에서 지목됨", () => {
  const now = new Date("2026-08-22T03:00:00.000Z")
  const MAX_LOOKBACK_MS = 26 * 60 * 60 * 1000

  test("정확히 26시간 전은 아직 허용된다", () => {
    // 예전 테스트는 2일 전 값(경계에서 22시간 떨어진 곳)만 썼다 —
    // 부등호가 > 에서 >= 로 바뀌어도 아무것도 깨지지 않았다.
    const boundary = new Date(now.getTime() - MAX_LOOKBACK_MS).toISOString()
    assert.equal(resolveDayStart(boundary, now).toISOString(), boundary)
  })

  test("26시간 + 1ms 는 거부된다", () => {
    const justOver = new Date(now.getTime() - MAX_LOOKBACK_MS - 1).toISOString()
    assert.equal(resolveDayStart(justOver, now).toISOString(), "2026-08-22T00:00:00.000Z")
  })

  test("현재 시각과 같은 값은 허용된다 (delta = 0)", () => {
    assert.equal(resolveDayStart(now.toISOString(), now).toISOString(), now.toISOString())
  })

  test("1ms 미래는 거부된다", () => {
    const future = new Date(now.getTime() + 1).toISOString()
    assert.equal(resolveDayStart(future, now).toISOString(), "2026-08-22T00:00:00.000Z")
  })

  test("newCardsStartedToday 검증 분기", () => {
    assert.throws(
      () => planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: -1, batchSize: 20 }),
      RangeError
    )
    assert.throws(
      () =>
        planQueue({ dailyNewCardLimit: 20, newCardsStartedToday: 1.5, batchSize: 20 }),
      RangeError
    )
  })
})

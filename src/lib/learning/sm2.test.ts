import { test, describe } from "node:test"
import assert from "node:assert/strict"

import {
  INITIAL_SCHEDULE_STATE,
  MAX_INTERVAL_DAYS,
  MIN_EASE_FACTOR,
  nextEaseFactor,
  nextInterval,
  scheduleCard,
  shouldRepeatInSession,
  type CardScheduleState,
  type ScheduledCard,
  type ReviewQuality,
} from "./sm2.ts"

const REVIEWED_AT = new Date("2026-03-08T12:00:00.000Z")
const MS_PER_DAY = 86_400_000

function state(overrides: Partial<CardScheduleState> = {}): CardScheduleState {
  return { ...INITIAL_SCHEDULE_STATE, ...overrides }
}

describe("nextEaseFactor — 원문 EF' 식", () => {
  // q=4 는 (5-q)=1 → 0.1 - 1*(0.08 + 1*0.02) = 0.1 - 0.1 = 0 → EF 불변.
  // 값을 베끼는 대신 식이 성립하는지 본다.
  test("q=4 는 EF 를 바꾸지 않는다 (식의 고정점)", () => {
    assert.equal(nextEaseFactor(2.5, 4), 2.5)
    assert.equal(nextEaseFactor(1.7, 4), 1.7)
  })

  test("q=5 는 EF 를 올리고 q<4 는 내린다 (단조성)", () => {
    assert.ok(nextEaseFactor(2.5, 5) > 2.5)
    assert.ok(nextEaseFactor(2.5, 3) < 2.5)
    assert.ok(nextEaseFactor(2.5, 0) < nextEaseFactor(2.5, 3))
  })

  test("q 가 클수록 EF 가 단조 증가한다", () => {
    const qualities: ReviewQuality[] = [0, 1, 2, 3, 4, 5]
    const factors = qualities.map((q) => nextEaseFactor(2.5, q))
    for (let i = 1; i < factors.length; i += 1) {
      assert.ok(factors[i] > factors[i - 1], `q=${i} 가 q=${i - 1} 보다 커야 한다`)
    }
  })

  test("하한 1.3 을 넘어 내려가지 않는다", () => {
    let ease = 2.5
    for (let i = 0; i < 50; i += 1) ease = nextEaseFactor(ease, 3)
    // 1차 출처의 literal 값으로 단언한다. MIN_EASE_FACTOR 로 비교하면 상수를 바꿔도
    // 검사가 같이 따라 움직여 아무것도 보지 않는다 (변이 프로브로 확인됨).
    assert.equal(ease, 1.3)
    assert.equal(MIN_EASE_FACTOR, 1.3, "상수가 1차 출처 값에서 벗어났다")
  })

  test("범위 밖 quality 는 조용히 넘어가지 않고 던진다", () => {
    assert.throws(() => nextEaseFactor(2.5, 6 as ReviewQuality), RangeError)
    assert.throws(() => nextEaseFactor(2.5, -1 as ReviewQuality), RangeError)
    assert.throws(() => nextEaseFactor(2.5, 3.5 as unknown as ReviewQuality), RangeError)
  })
})

describe("nextInterval — I(1)=1, I(2)=6, I(n)=round(I(n-1)*EF)", () => {
  test("첫 성공은 1일, 두 번째 성공은 6일", () => {
    assert.equal(nextInterval(0, 0, 2.5), 1)
    assert.equal(nextInterval(1, 1, 2.5), 6)
  })

  test("세 번째부터는 직전 간격 × EF 를 반올림", () => {
    assert.equal(nextInterval(2, 6, 2.5), 15)
    assert.equal(nextInterval(3, 15, 2.5), 38) // 37.5 → 38
  })

  test("손상된 행(간격 0 인데 반복 3회)이 들어와도 0일을 돌려주지 않는다", () => {
    // round(0 * 2.5) = 0 → due_at 이 과거가 되어 큐가 무한 반복된다.
    // 이 하한이 실제로 발화하는 유일한 입력이다.
    assert.equal(nextInterval(3, 0, 2.5), 1)
  })
})

describe("scheduleCard", () => {
  test("실패(q<3)는 반복을 0 으로 되돌리고 EF 는 유지한다", () => {
    const before = state({ easeFactor: 2.36, intervalDays: 15, repetitions: 3 })
    const after = scheduleCard(before, 1, REVIEWED_AT)

    assert.equal(after.repetitions, 0)
    assert.equal(after.intervalDays, 1)
    assert.equal(after.easeFactor, 2.36, "원문 step 6 — 실패 시 EF 를 바꾸지 않는다")
    assert.equal(after.lapses, 1)
  })

  test("성공은 반복을 늘리고 lapses 는 건드리지 않는다", () => {
    const after = scheduleCard(state({ lapses: 2 }), 5, REVIEWED_AT)
    assert.equal(after.repetitions, 1)
    assert.equal(after.lapses, 2)
  })

  test("dueAt 은 24시간 단위로 더해진다 (DST 무관)", () => {
    // 2026-03-08 은 미국 DST 전환일이다. 로컬 캘린더로 더하면 23시간이 된다.
    const after = scheduleCard(state({ repetitions: 1, intervalDays: 1 }), 4, REVIEWED_AT)
    const elapsed = after.dueAt.getTime() - REVIEWED_AT.getTime()
    assert.equal(elapsed, after.intervalDays * MS_PER_DAY)
  })

  test("연속 성공은 간격을 단조 증가시킨다", () => {
    let current = state()
    let previousInterval = 0
    for (let i = 0; i < 6; i += 1) {
      const next = scheduleCard(current, 4, REVIEWED_AT)
      assert.ok(
        next.intervalDays > previousInterval,
        `${i}번째 복습에서 간격이 줄었다: ${previousInterval} → ${next.intervalDays}`
      )
      previousInterval = next.intervalDays
      current = next
    }
  })

  test("깨진 상태는 조용히 보정되지 않고 던진다", () => {
    assert.throws(() => scheduleCard(state({ easeFactor: 0.5 }), 4, REVIEWED_AT), RangeError)
    assert.throws(() => scheduleCard(state({ intervalDays: -1 }), 4, REVIEWED_AT), RangeError)
    assert.throws(() => scheduleCard(state(), 4, new Date("nope")), RangeError)
  })

  test("입력 상태를 변형하지 않는다 (순수 함수)", () => {
    const before = state({ easeFactor: 2.5, intervalDays: 6, repetitions: 2, lapses: 0 })
    const snapshot = { ...before }
    scheduleCard(before, 0, REVIEWED_AT)
    assert.deepEqual(before, snapshot)
  })
})

describe("shouldRepeatInSession — 원문 step 7", () => {
  test("q<4 는 세션 안에서 다시 나온다", () => {
    assert.equal(shouldRepeatInSession(3), true)
    assert.equal(shouldRepeatInSession(4), false)
    assert.equal(shouldRepeatInSession(5), false)
  })
})

describe("미커버였던 경계 — 전수검수에서 지목됨", () => {
  test("repetitions·lapses 가 깨져 있어도 던진다", () => {
    // easeFactor·intervalDays 만 검사하고 나머지 두 분기는 한 번도 실행되지 않았다.
    assert.throws(() => scheduleCard(state({ repetitions: -1 }), 4, REVIEWED_AT), RangeError)
    assert.throws(() => scheduleCard(state({ lapses: -1 }), 4, REVIEWED_AT), RangeError)
    assert.throws(
      () => scheduleCard(state({ repetitions: 1.5 as unknown as number }), 4, REVIEWED_AT),
      RangeError
    )
  })

  test("합격 경계는 정확히 q=3 이다", () => {
    // q=2 와 q=3 을 아무 테스트도 넣어보지 않았다 — 경계가 2 나 4 로 밀려도 안 깨졌다.
    const before = state({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 })

    const failed = scheduleCard(before, 2, REVIEWED_AT)
    assert.equal(failed.repetitions, 0, "q=2 는 실패여야 한다")
    assert.equal(failed.lapses, 1)
    assert.equal(failed.easeFactor, 2.5, "실패 시 EF 는 그대로")

    const passed = scheduleCard(before, 3, REVIEWED_AT)
    assert.equal(passed.repetitions, 3, "q=3 은 합격이어야 한다")
    assert.equal(passed.lapses, 0)
    assert.ok(passed.easeFactor < 2.5, "q=3 은 EF 를 내린다")
  })

  test("shouldRepeatInSession 도 범위 밖 입력을 던진다", () => {
    assert.throws(() => shouldRepeatInSession(6 as ReviewQuality), RangeError)
    assert.throws(() => shouldRepeatInSession(-1 as ReviewQuality), RangeError)
  })
})

describe("간격 상한 — 정수 범위를 넘지 않는다", () => {
  test("연속 성공이 아무리 쌓여도 dueAt 이 Invalid Date 가 되지 않는다", () => {
    // 상한이 없으면 20여 회쯤에 interval_days 가 INT32 를 넘고,
    // 조금 더 가면 dueAt 이 NaN 이 되어 DB 쓰기 직전 toISOString() 에서 터진다.
    let current: ScheduledCard = scheduleCard(state(), 5, REVIEWED_AT)
    for (let i = 0; i < 60; i += 1) {
      current = scheduleCard(current, 5, REVIEWED_AT)
      assert.ok(Number.isInteger(current.intervalDays), `${i}회차에 정수가 아니다`)
      assert.ok(current.intervalDays <= MAX_INTERVAL_DAYS, `${i}회차에 상한 초과`)
      assert.ok(!Number.isNaN(current.dueAt.getTime()), `${i}회차에 Invalid Date`)
    }
    assert.equal(current.intervalDays, MAX_INTERVAL_DAYS, "상한에 수렴해야 한다")
  })

  test("상한은 Postgres INTEGER 범위 안이다", () => {
    assert.ok(MAX_INTERVAL_DAYS < 2_147_483_647)
  })
})

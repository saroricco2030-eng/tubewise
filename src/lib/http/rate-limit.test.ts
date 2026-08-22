import { test, describe, beforeEach } from "node:test"
import assert from "node:assert/strict"

import { checkRateLimit, RATE_LIMITS, resetRateLimitsForTest } from "./rate-limit.ts"

const T0 = 1_700_000_000_000

describe("checkRateLimit", () => {
  beforeEach(() => resetRateLimitsForTest())

  test("상한까지는 허용하고 그 다음을 막는다", () => {
    const rule = RATE_LIMITS.aiExtraction
    for (let i = 0; i < rule.max; i += 1) {
      const verdict = checkRateLimit("aiExtraction", "user-1", T0)
      assert.equal(verdict.allowed, true, `${i + 1}번째 요청이 막혔다`)
      assert.equal(verdict.remaining, rule.max - i - 1)
    }

    const blocked = checkRateLimit("aiExtraction", "user-1", T0)
    assert.equal(blocked.allowed, false)
    assert.equal(blocked.remaining, 0)
    assert.ok(blocked.retryAfterSeconds > 0, "Retry-After 를 알려줘야 한다")
  })

  test("사용자끼리 서로 영향을 주지 않는다", () => {
    for (let i = 0; i < RATE_LIMITS.aiExtraction.max; i += 1) {
      checkRateLimit("aiExtraction", "user-1", T0)
    }
    assert.equal(checkRateLimit("aiExtraction", "user-2", T0).allowed, true)
  })

  test("버킷끼리 서로 영향을 주지 않는다", () => {
    for (let i = 0; i < RATE_LIMITS.aiExtraction.max; i += 1) {
      checkRateLimit("aiExtraction", "user-1", T0)
    }
    assert.equal(checkRateLimit("reviewGrading", "user-1", T0).allowed, true)
  })

  test("윈도우가 지나면 다시 열린다", () => {
    const rule = RATE_LIMITS.aiExtraction
    for (let i = 0; i < rule.max; i += 1) checkRateLimit("aiExtraction", "user-1", T0)
    assert.equal(checkRateLimit("aiExtraction", "user-1", T0).allowed, false)

    const afterWindow = T0 + rule.windowMs + 1
    assert.equal(checkRateLimit("aiExtraction", "user-1", afterWindow).allowed, true)
  })

  test("윈도우 경계 직전에는 아직 막혀 있다", () => {
    const rule = RATE_LIMITS.aiExtraction
    for (let i = 0; i < rule.max; i += 1) checkRateLimit("aiExtraction", "user-1", T0)
    assert.equal(checkRateLimit("aiExtraction", "user-1", T0 + rule.windowMs - 1).allowed, false)
  })

  test("작업 생성 상한이 실제 동작으로 나타난다", () => {
    // 헛돌던 형태: 같은 파일에서 읽은 두 리터럴을 비교할 뿐 프로덕션 코드를 한 줄도
    // 실행하지 않았다. 이제 두 버킷을 **같은 횟수만큼 실제로 호출**해서 차이를 관측한다.
    const probes = RATE_LIMITS.aiExtraction.max
    let jobAllowed = 0
    let aiAllowed = 0
    for (let i = 0; i < probes; i += 1) {
      if (checkRateLimit("jobCreation", "user-1", T0).allowed) jobAllowed += 1
      if (checkRateLimit("aiExtraction", "user-1", T0).allowed) aiAllowed += 1
    }
    assert.ok(jobAllowed < aiAllowed, `작업 생성 ${jobAllowed} · 추출 ${aiAllowed}`)
    assert.equal(aiAllowed, probes, "추출은 상한까지 전부 통과해야 한다")
  })

  test("evictExpired 가 실제로 만료된 키를 지운다", () => {
    // 이 루프는 windows.size < 1000 조기 반환에 항상 걸려 한 번도 실행되지 않았다.
    const KEYS = 1_100
    for (let i = 0; i < KEYS; i += 1) checkRateLimit("aiExtraction", `bulk-${i}`, T0)

    // 윈도우가 지난 시점에 한 번 더 호출하면 그때 정리가 돈다.
    const after = T0 + RATE_LIMITS.aiExtraction.windowMs + 1
    const verdict = checkRateLimit("aiExtraction", "bulk-0", after)
    assert.equal(verdict.allowed, true)
    // 정리가 돌았다면 만료 키가 남아 있지 않으므로 같은 사용자가 다시 상한까지 쓸 수 있다.
    for (let i = 1; i < RATE_LIMITS.aiExtraction.max; i += 1) {
      assert.equal(checkRateLimit("aiExtraction", "bulk-0", after).allowed, true)
    }
    assert.equal(checkRateLimit("aiExtraction", "bulk-0", after).allowed, false)
  })
})

describe("checkRateLimit — 창 경계 (라운드 1 미커버)", () => {
  test("resetAt 직전에는 여전히 막히고, resetAt 에 정확히 풀린다", () => {
    resetRateLimitsForTest()
    const rule = RATE_LIMITS.aiExtraction
    const t0 = 1_000_000

    for (let i = 0; i < rule.max; i += 1) {
      assert.equal(checkRateLimit("aiExtraction", "u", t0).allowed, true, `${i}번째는 통과해야 한다`)
    }
    assert.equal(checkRateLimit("aiExtraction", "u", t0).allowed, false)

    // 창이 끝나기 1ms 전 — 아직 막힌다.
    assert.equal(checkRateLimit("aiExtraction", "u", t0 + rule.windowMs - 1).allowed, false)

    // 🔴 경계 그 자체. 구현이 `<` 인지 `<=` 인지가 여기서 갈린다.
    assert.equal(checkRateLimit("aiExtraction", "u", t0 + rule.windowMs).allowed, true)
  })

  test("retryAfterSeconds 는 0 이 아니다 — 0 이면 클라이언트가 즉시 재시도한다", () => {
    resetRateLimitsForTest()
    const rule = RATE_LIMITS.aiExtraction
    const t0 = 2_000_000
    for (let i = 0; i < rule.max; i += 1) checkRateLimit("aiExtraction", "v", t0)

    // 창 끝 1ms 전이면 올림해서 1초. 0 을 돌려주면 재시도 폭풍이 된다.
    const verdict = checkRateLimit("aiExtraction", "v", t0 + rule.windowMs - 1)
    assert.equal(verdict.allowed, false)
    assert.ok(verdict.retryAfterSeconds >= 1, `retryAfterSeconds=${verdict.retryAfterSeconds}`)
  })

  test("버킷과 신원이 서로를 오염시키지 않는다", () => {
    resetRateLimitsForTest()
    const t0 = 3_000_000
    for (let i = 0; i < RATE_LIMITS.aiExtraction.max; i += 1) {
      checkRateLimit("aiExtraction", "a", t0)
    }
    assert.equal(checkRateLimit("aiExtraction", "a", t0).allowed, false)
    assert.equal(checkRateLimit("aiExtraction", "b", t0).allowed, true)
    assert.equal(checkRateLimit("externalFetch", "a", t0).allowed, true)
  })
})

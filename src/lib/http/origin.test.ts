import { test, describe } from "node:test"
import assert from "node:assert/strict"

import { checkOrigin, isMutationAllowed } from "./origin.ts"

const APP = "https://tubewise.example.com"

function check(overrides: Partial<Parameters<typeof checkOrigin>[0]> = {}) {
  return checkOrigin({
    requestUrl: `${APP}/api/cards/review`,
    origin: null,
    referer: null,
    ...overrides,
  })
}

describe("checkOrigin", () => {
  test("같은 오리진이면 통과", () => {
    assert.equal(check({ origin: APP }), "same-origin")
    // Referer 는 경로를 포함하지만 오리진만 비교한다.
    assert.equal(check({ referer: `${APP}/review` }), "same-origin")
  })

  test("Origin 이 Referer 보다 우선한다", () => {
    // 둘이 엇갈리면 Origin 을 믿는다 — 브라우저가 더 엄격하게 채우는 헤더다.
    assert.equal(check({ origin: "https://evil.com", referer: APP }), "cross-origin")
  })

  test("다른 오리진은 막는다", () => {
    for (const hostile of [
      "https://evil.com",
      "http://tubewise.example.com", // 스킴이 다르면 다른 오리진이다
      "https://tubewise.example.com.evil.com", // 접두사 일치 공격
      "https://evil.com/tubewise.example.com",
      "https://tubewise.example.com:8443", // 포트가 다르면 다른 오리진이다
    ]) {
      assert.equal(check({ origin: hostile }), "cross-origin", `허용됨: ${hostile}`)
    }
  })

  test("둘 다 없으면 브라우저 요청이 아니다", () => {
    assert.equal(check(), "no-origin-header")
  })

  test("URL 이 아닌 헤더는 malformed", () => {
    assert.equal(check({ origin: "not a url" }), "malformed")
    assert.equal(check({ origin: "null" }), "malformed")
  })

  test("프록시 뒤: 배포 URL 을 허용 목록으로 쓴다", () => {
    const verdict = checkOrigin({
      requestUrl: "http://10.0.0.7:3000/api/cards/review", // 내부 호스트
      origin: APP,
      referer: null,
      configuredSiteUrl: APP,
    })
    assert.equal(verdict, "same-origin")
  })

  test("설정된 배포 URL 이 깨져 있어도 통과시키지 않는다", () => {
    const verdict = checkOrigin({
      requestUrl: "http://10.0.0.7:3000/api/x",
      origin: "https://evil.com",
      referer: null,
      configuredSiteUrl: "))broken((",
    })
    assert.equal(verdict, "cross-origin")
  })
})

describe("isMutationAllowed", () => {
  test("같은 오리진과 헤더 없음만 허용한다", () => {
    assert.equal(isMutationAllowed("same-origin"), true)
    assert.equal(isMutationAllowed("no-origin-header"), true)
  })

  test("교차 오리진과 malformed 는 거부한다", () => {
    assert.equal(isMutationAllowed("cross-origin"), false)
    // 파싱되지 않는 헤더를 "판단 불가" 로 통과시키면 그게 우회 경로가 된다.
    assert.equal(isMutationAllowed("malformed"), false)
  })
})

import { test, describe } from "node:test"
import assert from "node:assert/strict"

import {
  buildSearchFilter,
  escapeLikeWildcards,
  MAX_SEARCH_LENGTH,
  quotePostgrestValue,
} from "./search-filter.ts"

describe("escapeLikeWildcards", () => {
  test("LIKE 와일드카드를 리터럴로 만든다", () => {
    assert.equal(escapeLikeWildcards("100%"), "100\\%")
    assert.equal(escapeLikeWildcards("a_b"), "a\\_b")
    assert.equal(escapeLikeWildcards("c:\\path"), "c:\\\\path")
  })

  test("평범한 글자는 건드리지 않는다", () => {
    assert.equal(escapeLikeWildcards("리액트 훅"), "리액트 훅")
  })
})

describe("quotePostgrestValue", () => {
  test("따옴표와 역슬래시를 이스케이프한다", () => {
    assert.equal(quotePostgrestValue('say "hi"'), '"say \\"hi\\""')
    assert.equal(quotePostgrestValue("a\\b"), '"a\\\\b"')
  })
})

describe("buildSearchFilter — 필터 인젝션", () => {
  test("빈 검색어는 필터를 만들지 않는다", () => {
    assert.equal(buildSearchFilter(""), null)
    assert.equal(buildSearchFilter("   "), null)
  })

  test("정상 검색어는 두 컬럼 ilike 로 펼쳐진다", () => {
    assert.equal(buildSearchFilter("react"), 'title.ilike."%react%",summary.ilike."%react%"')
  })

  // 이전 구현을 깨뜨린 실제 payload 들.
  const injectionPayloads = [
    "a,user_id.neq.00000000-0000-0000-0000-000000000000",
    "x),or(id.gt.0",
    'quote" or "1"="1',
    "wild%card_",
  ]

  for (const payload of injectionPayloads) {
    test(`payload 를 항 하나 안에 가둔다: ${payload.slice(0, 24)}`, () => {
      const filter = buildSearchFilter(payload)
      assert.ok(filter, "필터가 만들어져야 한다")

      // 항은 정확히 두 개다. 쪼개져 늘어나면 인젝션이 성립한 것이다.
      const terms = filter!.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      assert.equal(terms.length, 2, `항이 2개여야 하는데 ${terms.length}개다: ${filter}`)
      assert.ok(terms[0].startsWith("title.ilike."))
      assert.ok(terms[1].startsWith("summary.ilike."))
    })
  }

  test("과도하게 긴 검색어는 상수 길이만큼만 남는다", () => {
    // 헛돌던 형태: 상한을 MAX_SEARCH_LENGTH 에서 다시 계산해 비교 → 상수를 바꾸면
    // 검사도 따라 움직여 아무것도 보지 않았다. 이제 **실제로 몇 글자가 남았는지**를 센다.
    const filter = buildSearchFilter("가".repeat(MAX_SEARCH_LENGTH + 500))
    assert.ok(filter)
    const pattern = /title\.ilike\."%(.*?)%"/.exec(filter!)
    assert.ok(pattern, `패턴을 파싱하지 못했다: ${filter}`)
    assert.equal(pattern![1].length, MAX_SEARCH_LENGTH)
    assert.equal(MAX_SEARCH_LENGTH, 120, "상수가 문서화된 값에서 벗어났다")
  })
})

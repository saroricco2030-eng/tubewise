/**
 * 지식베이스 검색어 → PostgREST `or=(...)` 필터 문자열. 순수 함수.
 *
 * 왜 따로 떼어냈나: 이전 코드는 이렇게 만들었다.
 *
 *   query.or(`title.ilike.%${search}%,summary.ilike.%${search}%`)
 *
 * `search` 에 쉼표나 괄호가 들어오면 필터 표현식 자체가 갈라진다.
 * 예: `a,summary.ilike.%%` → 사용자가 필터 항을 하나 더 붙인 셈이 된다.
 * RLS 가 남의 행을 막아주긴 하지만, 그건 다른 층의 방어이지 이 버그의 수정이 아니다.
 * 실제로는 `,` 하나만 쳐도 500 이 나거나 결과가 조용히 달라진다.
 *
 * PostgREST 는 예약문자를 담은 값을 큰따옴표로 감싸는 것을 허용한다.
 * 그래서 ① LIKE 와일드카드를 이스케이프하고 ② 값을 따옴표로 감싼다.
 */

const SEARCHABLE_COLUMNS = ["title", "summary"] as const

/** 검색어 상한. 없으면 URL 길이 제한에 먼저 부딪히고 오류 문구가 엉뚱해진다. */
export const MAX_SEARCH_LENGTH = 120

/** `%` `_` 는 LIKE 와일드카드다. 사용자가 친 글자 그대로 찾게 만든다. */
export function escapeLikeWildcards(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

/** PostgREST 인용 값 안에서 `"` 와 `\` 를 이스케이프한다. */
export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

/** 검색어가 비었으면 null — 호출부가 필터를 아예 붙이지 않는다. */
export function buildSearchFilter(rawSearch: string): string | null {
  const trimmed = rawSearch.trim().slice(0, MAX_SEARCH_LENGTH)
  if (trimmed.length === 0) return null

  const pattern = quotePostgrestValue(`%${escapeLikeWildcards(trimmed)}%`)
  return SEARCHABLE_COLUMNS.map((column) => `${column}.ilike.${pattern}`).join(",")
}

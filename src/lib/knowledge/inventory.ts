import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * "지우면 무엇이 사라지는가" 를 세는 유일한 곳.
 *
 * 삭제 확인 문구에 "3건" 이라고 쓰면 사용자는 항목 3개를 상상한다. 실제로는
 * 요약 3 + 카드 24 + 복습 기록 180 + 자막 3 일 수 있다. 종류별로 센다.
 *
 * 🔴 여기서 실제로 두 번 사고가 났다. 둘 다 기록해 둔다:
 *   ① 처음에는 13개 중 9개만 덮었다 — CASCADE 는 13개를 지우는데 검증은 9개만 봐서
 *      `verified: true` 가 "세는 9개가 0" 을 뜻했다.
 *   ② 그걸 고치며 `select("*")` 로 셌다. `user_secrets` 는 테이블 SELECT 가 회수되고
 *      컬럼만 열려 있어(002) `*` 확장이 42501 로 실패했고, count=null → hasUncountable →
 *      **계정 삭제가 영구히 503** 이 됐다. 삭제권이 코드상 실행 불가였다.
 *
 * 그래서 이제 각 테이블마다 **셀 때 쓸 컬럼을 명시**한다. 권한이 열린 컬럼이어야 한다.
 * `*` 는 편해 보이지만 컬럼 권한이 걸린 테이블에서는 조용히 실패한다.
 *
 * ⚠️ 새 테이블을 만들면 여기에 추가한다. 그러지 않으면 삭제 검증이 조용히 눈을 감는다.
 */

type CountStrategy =
  /** 사용자 컬럼으로 직접 센다. */
  | { kind: "direct"; userColumn: string }
  /** 사용자 컬럼이 없어 부모를 inner join 해서 센다. */
  | { kind: "joined"; joinPath: string; userColumn: string }

interface TableSpec {
  /** 화면·검증에서 이 항목을 식별하는 키. 테이블명과 1:1 이 아닐 수 있다(자막). */
  key: string
  table: string
  label: string
  /** count 쿼리의 select 목록. **권한이 열린 컬럼**이어야 한다. `*` 를 쓰지 않는다. */
  countColumn: string
  strategy: CountStrategy
}

/** 사용자 데이터가 사는 모든 테이블. 순서는 화면 표시 순서다. */
export const USER_DATA_TABLES: readonly TableSpec[] = [
  { key: "summaries", table: "summaries", label: "요약", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "learning_cards", table: "learning_cards", label: "회상 문항", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "card_reviews", table: "card_reviews", label: "복습 기록", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "videos", table: "videos", label: "영상", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  // 자막은 user_id 를 갖지 않는다 — videos 를 거친다.
  { key: "transcripts", table: "transcripts", label: "자막", countColumn: "id", strategy: { kind: "joined", joinPath: "videos", userColumn: "user_id" } },
  { key: "channels", table: "channels", label: "채널", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "playlists", table: "playlists", label: "재생목록", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "tags", table: "tags", label: "태그", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  // summary_tags 는 id 컬럼이 없다 — PK 가 (summary_id, tag_id) 다.
  { key: "summary_tags", table: "summary_tags", label: "태그 연결", countColumn: "summary_id", strategy: { kind: "joined", joinPath: "summaries", userColumn: "user_id" } },
  { key: "processing_jobs", table: "processing_jobs", label: "일괄 작업", countColumn: "id", strategy: { kind: "direct", userColumn: "user_id" } },
  { key: "job_items", table: "job_items", label: "작업 항목", countColumn: "id", strategy: { kind: "joined", joinPath: "processing_jobs", userColumn: "user_id" } },
  // 🔴 user_secrets 는 암호문 컬럼의 SELECT 가 회수돼 있다(002). user_id 만 센다.
  { key: "user_secrets", table: "user_secrets", label: "저장된 API 키", countColumn: "user_id", strategy: { kind: "direct", userColumn: "user_id" } },
  // 🔴 profiles 도 컬럼 단위 권한이다(005). id 는 열려 있다.
  { key: "profiles", table: "profiles", label: "프로필", countColumn: "id", strategy: { kind: "direct", userColumn: "id" } },
] as const

export interface InventoryEntry {
  key: string
  table: string
  label: string
  /** null 이면 세지 못했다는 뜻이다. 0 과 구분한다 — 0 은 검증된 없음이다. */
  count: number | null
  error: string | null
}

export interface Inventory {
  entries: InventoryEntry[]
  /** 하나라도 세지 못했으면 참. 이 값이 참이면 "전부 지웁니다" 라고 말하지 않는다. */
  hasUncountable: boolean
}

async function countOne(
  supabase: SupabaseClient,
  userId: string,
  spec: TableSpec
): Promise<{ count: number | null; error: string | null }> {
  // joined 는 inner join 으로 한 번에 센다. 부모 id 를 전부 받아 `.in()` 으로 넘기면
  // 왕복이 두 번이고 URL 이 데이터 크기에 비례하며, 부모 조회가 행 상한에 걸리면
  // **잘린 집합으로 센 수가 "검증된 수" 로 나간다.**
  const selection =
    spec.strategy.kind === "direct"
      ? spec.countColumn
      : `${spec.countColumn}, ${spec.strategy.joinPath}!inner(${spec.strategy.userColumn})`

  const column =
    spec.strategy.kind === "direct"
      ? spec.strategy.userColumn
      : `${spec.strategy.joinPath}.${spec.strategy.userColumn}`

  const { count, error } = await supabase
    .from(spec.table)
    .select(selection, { count: "exact", head: true })
    .eq(column, userId)

  if (error) return { count: null, error: error.message }
  return { count: count ?? 0, error: null }
}

export async function buildInventory(
  supabase: SupabaseClient,
  userId: string
): Promise<Inventory> {
  const entries = await Promise.all(
    USER_DATA_TABLES.map(async (spec) => {
      const { count, error } = await countOne(supabase, userId, spec)
      return { key: spec.key, table: spec.table, label: spec.label, count, error }
    })
  )

  return {
    entries,
    hasUncountable: entries.some((entry) => entry.count === null),
  }
}

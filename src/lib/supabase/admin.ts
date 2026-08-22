import "server-only"

import { createClient as createSupabaseClient } from "@supabase/supabase-js"

/**
 * service_role 클라이언트. RLS 와 컬럼 권한을 모두 우회한다.
 *
 * 🔴 정당한 사용처는 **두 곳뿐**이다. 새로 늘리지 않는다.
 *
 *   ① `lib/secrets/store.ts` — user_secrets 의 암호문 컬럼을 읽고 쓴다.
 *      그 컬럼은 anon/authenticated 역할에서 SELECT 권한이 회수돼 있어(002)
 *      일반 클라이언트로는 읽을 수 없다.
 *   ② `app/api/account/route.ts` — 계정 삭제(auth.admin.deleteUser)와 그 사후 검증.
 *      auth.users 를 지우는 것은 service_role 로만 가능하다.
 *
 * (예전 주석은 "유일한 사용처는 store.ts" 라고 단언했지만 ②가 이미 쓰고 있었다.
 *  코드가 하지 않는 불변식을 문서가 약속하면, 읽는 사람은 없는 보호를 믿는다.)
 *
 * 세 번째가 필요해 보이면 거의 항상 RLS 정책이 잘못된 것이다. 우회가 아니라 정책을 고친다.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set")
  if (!serviceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set. It is required to read encrypted user secrets " +
        "and must never be exposed to the browser (no NEXT_PUBLIC_ prefix)."
    )
  }

  return createSupabaseClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

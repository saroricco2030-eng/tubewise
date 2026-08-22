import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"
import { isSealedSecret, openSecret, sealSecret, secretHint } from "@/lib/crypto/secret-box"

/**
 * 사용자 API 키 저장소. 서버 전용.
 *
 * 규칙 하나: **평문 키는 이 모듈 밖으로 나가지 않는다.** 화면에는 힌트만 간다.
 *
 * 읽기·쓰기 **모두** service_role 로 한다. 암호문 컬럼은 002 에서 클라이언트 역할의
 * SELECT 권한이 회수됐고, 쓰기도 같은 클라이언트로 하는 편이 경로가 하나뿐이라 낫다.
 * 대신 **user_id 를 항상 명시적으로 건다** — service_role 은 RLS 를 우회하므로,
 * 그 필터를 빠뜨리면 남의 행을 건드릴 수 있다. 이 파일의 모든 쿼리에 `.eq("user_id", …)`
 * 또는 `user_id` 를 포함한 upsert 키가 있는지 확인할 것.
 *
 * (예전 주석은 "저장은 사용자의 세션(RLS)으로" 라고 적혀 있었지만 실제로는 아니었다.
 *  002 의 WITH CHECK 이 쓰기 경로에서 작동한다고 믿게 만드는 문장이었다.)
 */

export type SecretProvider = "anthropic" | "youtube"

interface ProviderColumns {
  ciphertext: "anthropic_key_ciphertext" | "youtube_key_ciphertext"
  hint: "anthropic_key_hint" | "youtube_key_hint"
  setAt: "anthropic_key_set_at" | "youtube_key_set_at"
}

const COLUMNS: Record<SecretProvider, ProviderColumns> = {
  anthropic: {
    ciphertext: "anthropic_key_ciphertext",
    hint: "anthropic_key_hint",
    setAt: "anthropic_key_set_at",
  },
  youtube: {
    ciphertext: "youtube_key_ciphertext",
    hint: "youtube_key_hint",
    setAt: "youtube_key_set_at",
  },
}

export interface SecretStatus {
  provider: SecretProvider
  isSet: boolean
  hint: string | null
  setAt: string | null
}

/**
 * 사용자가 저장한 키를 평문으로 돌려준다. 호출부는 이것을 로그·응답에 넣지 않는다.
 *
 * 반환이 `null` 인 경우와 던지는 경우를 구분한다:
 *   null  — 키를 저장한 적이 없다 (검증된 없음)
 *   throw — 읽거나 복호화하지 못했다 (판정 불가)
 * 두 경우를 합치면 "키를 넣었는데 왜 수동 모드가 뜨지" 를 영원히 못 잡는다.
 */
export async function readUserSecret(
  userId: string,
  provider: SecretProvider
): Promise<string | null> {
  const admin = createAdminClient()
  const column = COLUMNS[provider].ciphertext

  const { data, error } = await admin
    .from("user_secrets")
    .select(column)
    .eq("user_id", userId)
    .maybeSingle()

  if (error) {
    throw new Error(`Failed to read ${provider} secret for user: ${error.message}`)
  }
  if (!data) return null

  const envelope = (data as Record<string, string | null>)[column]
  if (!envelope) return null

  // 🔴 봉투가 아닌 값이 들어 있을 수 있다 — 002 이전의 평문, 또는 손상된 행.
  // 그대로 openSecret 에 넘기면 복호화 예외가 500 으로 올라가 "키를 넣었는데 왜 안 되지" 가 된다.
  // 없음(null)과 못 읽음(예외)을 가른다 — 못 읽음은 무엇을 해야 하는지 말한다.
  if (!isSealedSecret(envelope)) {
    throw new Error(
      `Stored ${provider} secret is not a valid envelope. ` +
        "설정에서 키를 다시 저장해야 합니다."
    )
  }

  return openSecret(envelope)
}

/** 저장/교체. 평문은 여기서만 본다. */
export async function writeUserSecret(
  userId: string,
  provider: SecretProvider,
  plaintext: string
): Promise<SecretStatus> {
  const trimmed = plaintext.trim()
  if (!trimmed) throw new Error("Refusing to store an empty API key")

  const { ciphertext, hint, setAt } = COLUMNS[provider]
  const now = new Date().toISOString()

  const admin = createAdminClient()
  const { error } = await admin.from("user_secrets").upsert(
    {
      user_id: userId,
      [ciphertext]: sealSecret(trimmed),
      [hint]: secretHint(trimmed),
      [setAt]: now,
    },
    { onConflict: "user_id" }
  )

  if (error) throw new Error(`Failed to store ${provider} secret: ${error.message}`)

  return { provider, isSet: true, hint: secretHint(trimmed), setAt: now }
}

export async function clearUserSecret(
  userId: string,
  provider: SecretProvider
): Promise<SecretStatus> {
  const { ciphertext, hint, setAt } = COLUMNS[provider]

  const admin = createAdminClient()
  const { error } = await admin
    .from("user_secrets")
    .update({ [ciphertext]: null, [hint]: null, [setAt]: null })
    .eq("user_id", userId)

  if (error) throw new Error(`Failed to clear ${provider} secret: ${error.message}`)

  return { provider, isSet: false, hint: null, setAt: null }
}

/** 화면용 상태. 암호문도 평문도 포함하지 않는다. */
export async function readSecretStatuses(userId: string): Promise<SecretStatus[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("user_secrets")
    .select(
      "anthropic_key_ciphertext, youtube_key_ciphertext, anthropic_key_hint, youtube_key_hint, anthropic_key_set_at, youtube_key_set_at"
    )
    .eq("user_id", userId)
    .maybeSingle()

  if (error) throw new Error(`Failed to read secret status: ${error.message}`)

  const row = (data ?? {}) as Record<string, string | null>
  return (Object.keys(COLUMNS) as SecretProvider[]).map((provider) => {
    const { ciphertext, hint, setAt } = COLUMNS[provider]
    return {
      provider,
      isSet: Boolean(row[ciphertext]),
      hint: row[hint] ?? null,
      setAt: row[setAt] ?? null,
    }
  })
}

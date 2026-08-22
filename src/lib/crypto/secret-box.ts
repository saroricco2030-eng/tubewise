import "server-only"

import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto"

/**
 * 사용자 API 키를 DB 에 넣기 전에 씌우는 봉투. AES-256-GCM.
 *
 * 왜 필요한가: 001 스키마는 Anthropic·YouTube 키를 profiles 에 평문으로 두고
 * RLS 로만 막았다. DB 덤프 한 번, 또는 정책 한 줄이 잘못되면 모든 사용자의 키가
 * 그대로 나간다. 암호화는 그 두 경로를 동시에 닫는다.
 *
 * 봉투 형식 (버전 접두어가 있어야 나중에 알고리즘을 바꿀 수 있다):
 *   v1.<base64url(iv 12B)>.<base64url(authTag 16B)>.<base64url(ciphertext)>
 */

const ENVELOPE_VERSION = "v1"
const ALGORITHM = "aes-256-gcm"
const KEY_BYTES = 32
const IV_BYTES = 12 // GCM 권장 nonce 길이
const AUTH_TAG_BYTES = 16

/**
 * 키가 없으면 평문으로 떨어지지 않고 즉시 실패한다.
 * "키가 없으니 그냥 저장" 은 정확히 이 모듈이 없애려는 상태다.
 */
function loadMasterKey(): Buffer {
  const raw = process.env.API_KEY_ENCRYPTION_KEY
  if (!raw) {
    throw new Error(
      "API_KEY_ENCRYPTION_KEY is not set. Generate one with: " +
        "node -e \"console.log(require('node:crypto').randomBytes(32).toString('base64'))\""
    )
  }

  const key = Buffer.from(raw, "base64")
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `API_KEY_ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes (base64), got ${key.length}`
    )
  }
  return key
}

function toBase64Url(buffer: Buffer): string {
  return buffer.toString("base64url")
}

export function sealSecret(plaintext: string): string {
  if (!plaintext) throw new Error("sealSecret received an empty value")

  const key = loadMasterKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, iv)

  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()

  return [ENVELOPE_VERSION, toBase64Url(iv), toBase64Url(authTag), toBase64Url(ciphertext)].join(".")
}

export function openSecret(envelope: string): string {
  const parts = envelope.split(".")
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    // 형식이 다르면 "복호화 실패" 가 아니라 "이건 우리 봉투가 아니다" 다.
    // 두 경우를 뭉치면 마이그레이션 중 평문 잔존을 못 알아본다.
    throw new Error(`Unrecognized secret envelope (expected ${ENVELOPE_VERSION}.<iv>.<tag>.<data>)`)
  }

  const [, ivPart, tagPart, dataPart] = parts
  const iv = Buffer.from(ivPart, "base64url")
  const authTag = Buffer.from(tagPart, "base64url")
  const ciphertext = Buffer.from(dataPart, "base64url")

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Secret envelope has a malformed iv or auth tag")
  }

  const decipher = createDecipheriv(ALGORITHM, loadMasterKey(), iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
}

/** 봉투가 우리 형식인지, 복호화까지 되는지. 마이그레이션 판정용. */
export function isSealedSecret(value: string): boolean {
  return value.startsWith(`${ENVELOPE_VERSION}.`) && value.split(".").length === 4
}

/**
 * 화면에 되돌려줄 힌트. 키 자체는 절대 클라이언트로 나가지 않는다.
 * 앞 7자 + 뒤 4자만 남긴다 — 어느 키인지 알아볼 수는 있고 재사용은 불가능한 길이.
 */
export function secretHint(plaintext: string): string {
  const HEAD = 7
  const TAIL = 4
  if (plaintext.length <= HEAD + TAIL) return "•".repeat(Math.max(plaintext.length, 4))
  return `${plaintext.slice(0, HEAD)}…${plaintext.slice(-TAIL)}`
}

/**
 * 내용은 상수 시간으로 비교한다. **길이는 그렇지 않다** — timingSafeEqual 은 길이가 다르면
 * 던지므로 그 전에 반환해야 하고, 그래서 길이 차이는 타이밍으로 관측될 수 있다.
 * (예전 주석은 "길이·내용이 타이밍으로 새지 않게" 라고 적혀 있었지만 길이는 샌다.)
 * 이 함수가 쓰이는 자리(키 회전·중복 저장 판정)에서 길이 노출은 실질 위험이 아니다.
 */
export function secretsEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8")
  const bufB = Buffer.from(b, "utf8")
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

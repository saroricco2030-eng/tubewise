import { test, describe, before } from "node:test"
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"

// 모듈이 로드 시점이 아니라 호출 시점에 키를 읽으므로, import 후에 설정해도 된다.
process.env.API_KEY_ENCRYPTION_KEY = randomBytes(32).toString("base64")

const { isSealedSecret, openSecret, sealSecret, secretHint, secretsEqual } = await import(
  "./secret-box.ts"
)

const SAMPLE_KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"

describe("sealSecret / openSecret", () => {
  test("왕복하면 원래 값이 나온다", () => {
    assert.equal(openSecret(sealSecret(SAMPLE_KEY)), SAMPLE_KEY)
  })

  test("같은 값도 매번 다른 봉투가 된다 (nonce 재사용 금지)", () => {
    // GCM 에서 같은 키·같은 nonce 로 두 번 암호화하면 평문이 복원 가능해진다.
    const a = sealSecret(SAMPLE_KEY)
    const b = sealSecret(SAMPLE_KEY)
    assert.notEqual(a, b)
    assert.equal(openSecret(a), openSecret(b))
  })

  test("봉투에 평문이 남지 않는다", () => {
    const envelope = sealSecret(SAMPLE_KEY)
    assert.ok(!envelope.includes(SAMPLE_KEY))
    assert.ok(!envelope.includes("sk-ant"))
  })

  test("유니코드도 그대로 왕복한다", () => {
    const value = "키-한글-🔑-テスト"
    assert.equal(openSecret(sealSecret(value)), value)
  })

  test("빈 값은 저장하지 않는다", () => {
    assert.throws(() => sealSecret(""), /empty/)
  })
})

describe("변조 탐지", () => {
  /**
   * base64 문자 하나를 바꾸는 것으로는 부족하다 — 마지막 문자는 남는 비트를 담고 있어
   * 바꿔도 같은 바이트로 디코드될 수 있다. 바이트를 뒤집고 다시 인코드한다.
   */
  function flipByte(base64url: string, index: number): string {
    const bytes = Buffer.from(base64url, "base64url")
    bytes[index] ^= 0xff
    return bytes.toString("base64url")
  }

  test("암호문을 건드리면 복호화가 실패한다", () => {
    const parts = sealSecret(SAMPLE_KEY).split(".")
    parts[3] = flipByte(parts[3], 0)
    assert.throws(() => openSecret(parts.join(".")))
  })

  test("암호문 끝을 건드려도 잡아낸다", () => {
    const parts = sealSecret(SAMPLE_KEY).split(".")
    const length = Buffer.from(parts[3], "base64url").length
    parts[3] = flipByte(parts[3], length - 1)
    assert.throws(() => openSecret(parts.join(".")))
  })

  test("auth tag 를 건드리면 복호화가 실패한다", () => {
    const parts = sealSecret(SAMPLE_KEY).split(".")
    parts[2] = flipByte(parts[2], 0)
    assert.throws(() => openSecret(parts.join(".")))
  })

  test("iv 를 건드리면 복호화가 실패한다", () => {
    const parts = sealSecret(SAMPLE_KEY).split(".")
    parts[1] = flipByte(parts[1], 0)
    assert.throws(() => openSecret(parts.join(".")))
  })

  test("우리 형식이 아닌 문자열은 '복호화 실패' 가 아니라 '형식 불일치' 로 구분된다", () => {
    // 마이그레이션 중 평문이 남아 있는 것을 알아보려면 두 경우가 달라야 한다.
    assert.throws(() => openSecret("sk-ant-plaintext-leftover"), /Unrecognized secret envelope/)
    assert.throws(() => openSecret("v2.a.b.c"), /Unrecognized secret envelope/)
  })
})

describe("isSealedSecret", () => {
  test("우리 봉투를 알아본다", () => {
    assert.equal(isSealedSecret(sealSecret(SAMPLE_KEY)), true)
  })

  test("평문은 봉투가 아니다", () => {
    assert.equal(isSealedSecret(SAMPLE_KEY), false)
    assert.equal(isSealedSecret(""), false)
  })
})

describe("secretHint", () => {
  test("어느 키인지는 알아보되 재사용은 불가능하다", () => {
    const hint = secretHint(SAMPLE_KEY)
    assert.ok(hint.startsWith("sk-ant-"))
    assert.ok(hint.endsWith(SAMPLE_KEY.slice(-4)))
    assert.ok(hint.length < 20, `힌트가 너무 길다: ${hint}`)
    assert.ok(!hint.includes(SAMPLE_KEY))
  })

  test("짧은 값은 통째로 가린다", () => {
    assert.equal(secretHint("abc"), "••••")
    assert.ok(!secretHint("abcdefgh").includes("abcdefgh"))
  })
})

describe("secretsEqual", () => {
  test("같으면 참, 다르면 거짓", () => {
    assert.equal(secretsEqual(SAMPLE_KEY, SAMPLE_KEY), true)
    assert.equal(secretsEqual(SAMPLE_KEY, SAMPLE_KEY + "x"), false)
    assert.equal(secretsEqual("a", "b"), false)
  })
})

describe("키 검증", () => {
  before(() => {
    // 각 테스트가 끝나면 되돌린다 — 다른 describe 블록이 같은 프로세스를 쓴다.
  })

  test("32바이트가 아닌 키는 거부한다", () => {
    const original = process.env.API_KEY_ENCRYPTION_KEY
    process.env.API_KEY_ENCRYPTION_KEY = Buffer.from("too-short").toString("base64")
    try {
      assert.throws(() => sealSecret("x"), /32 bytes/)
    } finally {
      process.env.API_KEY_ENCRYPTION_KEY = original
    }
  })

  test("키가 없으면 평문으로 떨어지지 않고 즉시 실패한다", () => {
    const original = process.env.API_KEY_ENCRYPTION_KEY
    delete process.env.API_KEY_ENCRYPTION_KEY
    try {
      assert.throws(() => sealSecret("x"), /API_KEY_ENCRYPTION_KEY is not set/)
    } finally {
      process.env.API_KEY_ENCRYPTION_KEY = original
    }
  })
})

describe("secretHint — 길이 (라운드 1 미커버)", () => {
  test("힌트로 키를 복원할 수 없다", () => {
    const key = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    const hint = secretHint(key)
    assert.ok(hint.length < key.length, "힌트가 원본보다 짧아야 한다")
    assert.ok(!key.includes(hint), "힌트가 원본의 연속 부분열이면 안 된다")
    // 앞 7 + 뒤 4 만 노출된다 — 그 사이는 반드시 가려진다.
    assert.ok(hint.startsWith("sk-ant-"))
    assert.ok(hint.endsWith("6789"))
    assert.ok(!hint.includes("KLMNOP"))
  })

  test("짧은 값은 아예 드러내지 않는다", () => {
    // 11자 이하면 앞7+뒤4 가 원본 전체가 된다 — 그때는 전부 가린다.
    assert.equal(secretHint("sk-ant-abcd"), "•".repeat(11))
    assert.equal(secretHint("abc"), "••••")
    assert.equal(secretHint(""), "••••")
  })
})

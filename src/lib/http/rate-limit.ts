/**
 * 사용자별 요청 상한. 고정 윈도우 카운터.
 *
 * ⚠️ 저장소가 **프로세스 메모리**다. 따라서 이 구현이 실제로 막는 것은
 * "한 인스턴스 안에서의 폭주" 뿐이다. 서버리스 다중 인스턴스나 여러 리전에서는
 * 인스턴스 수만큼 상한이 곱해진다. 그 사실을 숨기지 않기 위해 이름과 주석에 적어 둔다.
 *
 * 실제 상한이 필요해지는 시점(공개 배포 · 유료화)에는 공유 저장소 기반으로 교체한다.
 * 교체 지점은 이 파일 하나이며, 호출부는 `checkRateLimit` 시그니처만 안다.
 */

export interface RateLimitRule {
  /** 윈도우 길이(ms). */
  windowMs: number
  /** 윈도우당 허용 요청 수. */
  max: number
}

export interface RateLimitVerdict {
  allowed: boolean
  remaining: number
  /** 다음 요청이 허용되기까지 남은 초. 429 응답의 Retry-After 로 쓴다. */
  retryAfterSeconds: number
}

const MINUTE = 60_000

/**
 * 값의 근거: 외부 표준이 아니라 이 앱의 비용 구조에서 나온 제품 결정이다.
 * 요약 1건이 Claude 입력 수만 토큰을 쓰므로 분당 10건이면 사용자 한 명이
 * 실수로 지갑을 비우기 어렵다. 표준 인용이 아니라 **이름**을 붙여 둔다.
 */
export const RATE_LIMITS = {
  /** 요약·카드 생성처럼 LLM 토큰을 태우는 경로. */
  aiExtraction: { windowMs: MINUTE, max: 10 } satisfies RateLimitRule,
  /** 자막·YouTube 메타 조회. 외부 쿼터를 태운다. */
  externalFetch: { windowMs: MINUTE, max: 30 } satisfies RateLimitRule,
  /** 배치 작업 생성. 한 건이 수백 영상을 큐에 넣는다. */
  jobCreation: { windowMs: 5 * MINUTE, max: 5 } satisfies RateLimitRule,
  /** 복습 채점. 사람이 실제로 낼 수 있는 속도보다 넉넉하게. */
  reviewGrading: { windowMs: MINUTE, max: 120 } satisfies RateLimitRule,
} as const

export type RateLimitBucket = keyof typeof RATE_LIMITS

interface WindowState {
  count: number
  resetAt: number
}

const windows = new Map<string, WindowState>()

/** 만료된 윈도우가 무한히 쌓이지 않게 한다. Map 은 스스로 비워지지 않는다. */
function evictExpired(now: number): void {
  if (windows.size < 1_000) return
  for (const [key, state] of windows) {
    if (state.resetAt <= now) windows.delete(key)
  }
}

export function checkRateLimit(
  bucket: RateLimitBucket,
  identity: string,
  now: number = Date.now()
): RateLimitVerdict {
  const rule = RATE_LIMITS[bucket]
  const key = `${bucket}:${identity}`

  evictExpired(now)

  const existing = windows.get(key)
  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + rule.windowMs })
    return { allowed: true, remaining: rule.max - 1, retryAfterSeconds: 0 }
  }

  if (existing.count >= rule.max) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    }
  }

  existing.count += 1
  return { allowed: true, remaining: rule.max - existing.count, retryAfterSeconds: 0 }
}

/** 테스트 전용. 프로세스 상태를 공유하는 테스트끼리 서로를 오염시키지 않게 한다. */
export function resetRateLimitsForTest(): void {
  windows.clear()
}

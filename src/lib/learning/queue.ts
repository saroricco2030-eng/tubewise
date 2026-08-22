/**
 * 복습 큐 구성 규칙 — 순수 함수. I/O 없음.
 *
 * 왜 필요한가: SM-2 는 "언제 다시 볼 것인가" 만 정한다. **얼마나 새로 시작할 것인가**는
 * 알고리즘 밖의 문제이고, 이 앱에서는 그게 더 급했다 — 500편 채널을 추출하면
 * 카드 수천 장이 생성 즉시 만기가 되어 큐가 사실상 사용 불가능해진다.
 *
 * 간격 반복 실무에서 유입 제어는 스케줄러만큼 중요하다. 하루에 감당할 수 있는 만큼만
 * 새로 시작하고, 나머지는 기다린다.
 */

/** 카드가 큐에서 차지하는 자리. 두 종류는 상한이 다르다. */
export type QueueSlot = "new" | "due"

export interface QueuePlan {
  /** 오늘 새로 시작할 수 있는 남은 장수. 0 이면 신규는 큐에 넣지 않는다. */
  newCardsAllowed: number
  /** 만기 복습은 상한을 두지 않는다 — 미루면 부채가 쌓이기만 한다. */
  dueCardsAllowed: number
}

export interface QueueInputs {
  dailyNewCardLimit: number
  /** 오늘 이미 처음 복습한 카드 수. learning_cards.first_reviewed_at 으로 센다. */
  newCardsStartedToday: number
  /** 한 번에 화면에 실을 최대 장수. */
  batchSize: number
}

export function planQueue(inputs: QueueInputs): QueuePlan {
  const { dailyNewCardLimit, newCardsStartedToday, batchSize } = inputs

  if (!Number.isInteger(dailyNewCardLimit) || dailyNewCardLimit < 0) {
    throw new RangeError(`dailyNewCardLimit must be a non-negative integer, got ${dailyNewCardLimit}`)
  }
  if (!Number.isInteger(newCardsStartedToday) || newCardsStartedToday < 0) {
    throw new RangeError(
      `newCardsStartedToday must be a non-negative integer, got ${newCardsStartedToday}`
    )
  }
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError(`batchSize must be a positive integer, got ${batchSize}`)
  }

  const remaining = Math.max(0, dailyNewCardLimit - newCardsStartedToday)

  return {
    newCardsAllowed: Math.min(remaining, batchSize),
    dueCardsAllowed: batchSize,
  }
}

/**
 * "오늘" 의 시작 시각.
 *
 * 서버가 UTC 자정을 쓰면 한국 사용자에게는 오전 9시에 날짜가 바뀐다 — 아침 복습이
 * 어제로 집계된다. 그래서 클라이언트가 자기 로컬 하루 시작을 보내고, 서버는 그 값이
 * 현실적인 범위 안에 있는지만 확인한다.
 *
 * 이 값을 조작하면 자기 신규 카드 상한만 늘어난다. 남에게 영향이 없고,
 * 애초에 사용자가 설정에서 바꿀 수 있는 값이라 조작할 이유도 없다.
 */
const MAX_DAY_START_LOOKBACK_MS = 26 * 60 * 60 * 1000

export function resolveDayStart(clientDayStartIso: string | null, now: Date): Date {
  if (!clientDayStartIso) return utcMidnight(now)

  const parsed = new Date(clientDayStartIso)
  if (Number.isNaN(parsed.getTime())) return utcMidnight(now)

  const delta = now.getTime() - parsed.getTime()
  // 미래이거나 26시간보다 과거면 신뢰하지 않는다.
  if (delta < 0 || delta > MAX_DAY_START_LOOKBACK_MS) return utcMidnight(now)

  return parsed
}

function utcMidnight(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

/**
 * leech 판정 — 반복해서 실패하는 카드는 알고리즘이 아니라 **카드가** 문제다.
 * 계속 큐에 두면 세션 전체가 그 한 장에 잡아먹힌다.
 *
 * 임계값은 표준이 아니라 제품 결정이다(profiles.leech_lapse_threshold).
 */
export function isLeech(lapses: number, threshold: number): boolean {
  if (!Number.isInteger(lapses) || lapses < 0) {
    throw new RangeError(`lapses must be a non-negative integer, got ${lapses}`)
  }
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new RangeError(`threshold must be a positive integer, got ${threshold}`)
  }
  return lapses >= threshold
}

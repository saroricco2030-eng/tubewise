/**
 * SuperMemo SM-2 간격 반복 스케줄러 — 순수 함수. I/O 없음.
 *
 * 출처: P.A. Wozniak, "SuperMemo 2" (super-memory.com/english/ol/sm2.htm)
 * 등급: VERIFIED — 1차 출처 원문을 열어 아래 네 식을 그대로 확인 (2026-08-22)
 *   I(1) := 1
 *   I(2) := 6
 *   I(n) := I(n-1) * EF                       (n > 2)
 *   EF'  := EF + (0.1 - (5-q) * (0.08 + (5-q) * 0.02))
 *   "If EF is less than 1.3 then let EF be 1.3."
 *   "If the quality response was lower than 3 then start repetitions for the item
 *    from the beginning without changing the E-Factor."
 *
 * ⚠️ 원문에 남는 모호함 하나 — 지어내지 않고 적어둔다.
 * 원문은 간격 계산(step 3)과 EF 갱신(step 5)을 따로 나열할 뿐 순서를 못박지 않는다.
 * 여기서는 **EF 를 먼저 갱신하고 그 EF 로 간격을 계산**한다. 그래야 방금 매긴 평가가
 * 바로 그 평가가 만드는 간격에 반영된다. 반대 순서를 쓰는 구현도 존재하며, 차이는
 * 반복 한 번만큼의 지연이다. 이 선택은 nextEaseFactor / nextInterval 이 분리돼 있어
 * 호출 순서만 바꾸면 되돌릴 수 있다.
 *
 * SM-2 보다 FSRS(Free Spaced Repetition Scheduler)가 같은 목표 파지율에서 복습 횟수를
 * 20~30% 줄인다는 벤치마크가 있으나 출처가 2차(블로그·앱 비교글)뿐이라 CLAIMED 다.
 * 채택하려면 FSRS 공개 가중치를 1차 출처에서 확인해야 한다. card_reviews 테이블이
 * 원본 평점을 남기는 이유가 그것이다 — 로그가 없으면 알고리즘 교체 시 전 카드가 리셋된다.
 */

/** SM-2 quality response. 0 = 전혀 기억 못 함, 5 = 완벽하게 즉시 회상. */
export type ReviewQuality = 0 | 1 | 2 | 3 | 4 | 5

export interface CardScheduleState {
  easeFactor: number
  intervalDays: number
  repetitions: number
  lapses: number
}

export interface ScheduledCard extends CardScheduleState {
  dueAt: Date
}

/** 원문: "If EF is less than 1.3 then let EF be 1.3." */
export const MIN_EASE_FACTOR = 1.3
/** 원문 예시가 새 항목에 부여하는 시작값. */
export const INITIAL_EASE_FACTOR = 2.5
/** 원문: I(1) := 1 */
export const FIRST_INTERVAL_DAYS = 1
/** 원문: I(2) := 6 */
export const SECOND_INTERVAL_DAYS = 6
/** 원문 step 6: q < 3 이면 처음부터 다시 시작한다. */
export const PASSING_QUALITY = 3
/** 원문 step 7: 세션 끝에 q < 4 인 항목을 다시 돌린다 (DB 일정과는 별개). */
export const SESSION_REPEAT_QUALITY = 4

/**
 * 간격 상한(일).
 *
 * 🔴 원문에는 없다 — **제품 결정**이다. 인용할 근거가 없다.
 * 왜 필요한가: 상한이 없으면 연속 성공이 쌓일 때 간격이 EF 배로 계속 커지고,
 * 20여 회쯤에 `interval_days` 가 INT32 를 넘어 Postgres 22003 이 나며,
 * 그보다 조금 더 가면 `dueAt` 이 Invalid Date 가 되어 `toISOString()` 이 던진다 —
 * 순수 함수가 아니라 DB 쓰기 직전에서 터진다.
 *
 * 100년(36,500일)은 "사실상 무한" 이면서 정수 범위 안에 있는 값이다.
 */
export const MAX_INTERVAL_DAYS = 36_500

const MS_PER_DAY = 24 * 60 * 60 * 1000

export const INITIAL_SCHEDULE_STATE: CardScheduleState = {
  easeFactor: INITIAL_EASE_FACTOR,
  intervalDays: 0,
  repetitions: 0,
  lapses: 0,
}

function assertValidQuality(quality: number): asserts quality is ReviewQuality {
  if (!Number.isInteger(quality) || quality < 0 || quality > 5) {
    throw new RangeError(
      `SM-2 quality must be an integer in 0..5, received ${JSON.stringify(quality)}`
    )
  }
}

function assertValidState(state: CardScheduleState): void {
  if (!Number.isFinite(state.easeFactor) || state.easeFactor < MIN_EASE_FACTOR) {
    throw new RangeError(
      `easeFactor must be a finite number >= ${MIN_EASE_FACTOR}, received ${state.easeFactor}`
    )
  }
  if (!Number.isInteger(state.intervalDays) || state.intervalDays < 0) {
    throw new RangeError(`intervalDays must be a non-negative integer, received ${state.intervalDays}`)
  }
  if (!Number.isInteger(state.repetitions) || state.repetitions < 0) {
    throw new RangeError(`repetitions must be a non-negative integer, received ${state.repetitions}`)
  }
  if (!Number.isInteger(state.lapses) || state.lapses < 0) {
    throw new RangeError(`lapses must be a non-negative integer, received ${state.lapses}`)
  }
}

/**
 * EF' := EF + (0.1 - (5-q) * (0.08 + (5-q) * 0.02)), 하한 1.3.
 * q < 3 일 때 원문은 EF 를 바꾸지 말라고 한다 — 호출부(scheduleCard)가 그 분기를 갖는다.
 */
export function nextEaseFactor(easeFactor: number, quality: ReviewQuality): number {
  assertValidQuality(quality)
  const q = quality
  const updated = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
  return Math.max(MIN_EASE_FACTOR, updated)
}

/**
 * I(1)=1, I(2)=6, I(n)=round(I(n-1) * EF).
 * `repetitionsBefore` 는 이번 성공을 세기 **전**의 값이다.
 */
export function nextInterval(
  repetitionsBefore: number,
  previousIntervalDays: number,
  easeFactor: number
): number {
  if (repetitionsBefore === 0) return FIRST_INTERVAL_DAYS
  if (repetitionsBefore === 1) return SECOND_INTERVAL_DAYS
  // 원문은 반올림 규칙을 "nearest integer" 로만 말한다. 하한 1일과 상한은 우리가 정한 것 —
  // 0 일이 되면 due_at 이 과거가 되어 큐가 무한 반복되고,
  // 상한이 없으면 정수 범위를 넘어 DB 쓰기 시점에 터진다.
  return Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(previousIntervalDays * easeFactor)))
}

/**
 * 한 번의 평가를 적용해 다음 일정을 만든다.
 *
 * 날짜 산술은 UTC 밀리초 덧셈이다. 간격 반복의 "1일" 은 달력상의 하루가 아니라 24시간이며,
 * 로컬 캘린더로 더하면 DST 전환일에 하루가 23시간 또는 25시간이 된다.
 */
export function scheduleCard(
  state: CardScheduleState,
  quality: ReviewQuality,
  reviewedAt: Date
): ScheduledCard {
  assertValidQuality(quality)
  assertValidState(state)
  if (Number.isNaN(reviewedAt.getTime())) {
    throw new RangeError("reviewedAt is an invalid Date")
  }

  if (quality < PASSING_QUALITY) {
    // 원문 step 6: 처음부터 다시 시작하되 EF 는 건드리지 않는다.
    return {
      easeFactor: state.easeFactor,
      intervalDays: FIRST_INTERVAL_DAYS,
      repetitions: 0,
      lapses: state.lapses + 1,
      dueAt: new Date(reviewedAt.getTime() + FIRST_INTERVAL_DAYS * MS_PER_DAY),
    }
  }

  const easeFactor = nextEaseFactor(state.easeFactor, quality)
  const intervalDays = nextInterval(state.repetitions, state.intervalDays, easeFactor)

  return {
    easeFactor,
    intervalDays,
    repetitions: state.repetitions + 1,
    lapses: state.lapses,
    dueAt: new Date(reviewedAt.getTime() + intervalDays * MS_PER_DAY),
  }
}

/** 원문 step 7 — 세션 안에서 다시 보여줄 항목인가. DB 일정과 무관하다. */
export function shouldRepeatInSession(quality: ReviewQuality): boolean {
  assertValidQuality(quality)
  return quality < SESSION_REPEAT_QUALITY
}

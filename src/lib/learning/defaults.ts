/**
 * 학습 설정의 기본값과 허용 범위 — **단일 출처**.
 *
 * 이 값들은 DB 컬럼 기본값(`003_schema_honesty_and_controls.sql`)과 짝을 이룬다.
 * 두 곳에 있는 것은 피할 수 없다(DB 는 앱 없이도 행을 만들어야 한다). 피할 수 있는 것은
 * **세 번째·네 번째 사본**이고, 그게 실제로 있었다 — 라우트 세 곳이 각자 `?? 20`, `?? 8`,
 * 그리고 zod `min`/`max` 를 따로 적고 있었다.
 *
 * 🔴 이 값들은 외부 표준이 아니라 **제품 결정**이다. 인용할 문헌이 없다.
 *    20 은 널리 쓰이는 간격 반복 앱들의 관행값이고, 8 은 "이 정도 틀렸으면 카드가 문제다"
 *    의 실무 경계다. 사용자가 설정에서 바꿀 수 있게 둔 이유가 그것이다.
 *
 * ⚠️ 여기를 바꾸면 003 의 `DEFAULT`·`CHECK` 도 같이 바꿔야 한다. 마이그레이션 없이 여기만
 *    바꾸면 앱과 DB 가 서로 다른 규칙을 강제하고, DB 쪽이 이긴다.
 */

export const DEFAULT_DAILY_NEW_CARD_LIMIT = 20
export const DEFAULT_LEECH_LAPSE_THRESHOLD = 8

/** 003 의 CHECK 제약과 같은 값이어야 한다. */
export const DAILY_NEW_CARD_LIMIT_BOUNDS = { min: 0, max: 200 } as const
export const LEECH_LAPSE_THRESHOLD_BOUNDS = { min: 2, max: 50 } as const

export interface LearningSettings {
  dailyNewCardLimit: number
  leechLapseThreshold: number
}

export const DEFAULT_LEARNING_SETTINGS: LearningSettings = {
  dailyNewCardLimit: DEFAULT_DAILY_NEW_CARD_LIMIT,
  leechLapseThreshold: DEFAULT_LEECH_LAPSE_THRESHOLD,
}

/**
 * 토큰 사용량 → 비용 추정. 순수 함수.
 *
 * 🔴 단가는 **외부에서 온 값**이다. 등급을 정직하게 붙인다.
 *
 *   등급: CLAIMED
 *   출처: Anthropic 모델 가격표 (캐시본, 기준일 2026-06-24)
 *   대조: 라이브 가격 페이지를 직접 열어 확인하지 **않았다**
 *
 * 그래서 이 모듈은 두 가지를 분리해서 내보낸다:
 *   · 토큰 수 — API 가 실측해 준 값. 신뢰할 수 있다.
 *   · 금액   — 위 단가를 곱한 **추정치**. 화면이 반드시 "추정" 이라고 말해야 한다.
 *
 * 단가가 바뀌면 환경변수로 덮어쓸 수 있게 했다. 코드에 박아두면 조용히 낡고,
 * 낡은 단가로 계산한 금액은 틀렸다는 표시 없이 맞는 것처럼 보인다.
 *
 * 틀리는 방향: 단가가 실제보다 낮으면 사용자가 예상보다 큰 청구서를 받는다.
 * 그래서 환경변수가 없을 때는 기본값을 쓰되, **화면이 기준일을 함께 보여준다.**
 */

export const PRICING_SOURCE_DATE = "2026-06-24"
export const PRICING_GRADE = "CLAIMED" as const

/** USD per 1,000,000 tokens. */
export interface ModelRate {
  inputPerMillionUsd: number
  outputPerMillionUsd: number
}

const DEFAULT_RATE: ModelRate = {
  inputPerMillionUsd: 5,
  outputPerMillionUsd: 25,
}

function readEnvRate(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback

  // 🔴 `Number.parseFloat` 이 아니라 `Number` 를 쓴다.
  // parseFloat 은 **부분 파싱**을 한다 — `"5,5"` → 5, `"3 USD"` → 3, `"5px"` → 5.
  // 오타가 조용히 채택되면 화면 금액이 실제보다 낮게 나오고, 그 차이는 청구서로 돌아온다.
  // Number 는 문자열 전체가 숫자일 때만 값을 준다.
  const parsed = Number(raw)

  // 환경변수가 깨져 있어도 0 으로 떨어뜨리지 않는다 — 0 원은 "무료" 로 읽힌다.
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export function currentRate(): ModelRate {
  return {
    inputPerMillionUsd: readEnvRate(
      "ANTHROPIC_INPUT_USD_PER_MTOK",
      DEFAULT_RATE.inputPerMillionUsd
    ),
    outputPerMillionUsd: readEnvRate(
      "ANTHROPIC_OUTPUT_USD_PER_MTOK",
      DEFAULT_RATE.outputPerMillionUsd
    ),
  }
}

export interface CostEstimate {
  inputTokens: number
  outputTokens: number
  /** USD. 추정치다 — 단가 등급은 CLAIMED. */
  estimatedUsd: number
  rate: ModelRate
  rateSourceDate: string
}

export function estimateCost(
  inputTokens: number,
  outputTokens: number,
  rate: ModelRate = currentRate()
): CostEstimate {
  if (!Number.isFinite(inputTokens) || inputTokens < 0) {
    throw new RangeError(`inputTokens must be a non-negative number, got ${inputTokens}`)
  }
  if (!Number.isFinite(outputTokens) || outputTokens < 0) {
    throw new RangeError(`outputTokens must be a non-negative number, got ${outputTokens}`)
  }

  const estimatedUsd =
    (inputTokens / 1_000_000) * rate.inputPerMillionUsd +
    (outputTokens / 1_000_000) * rate.outputPerMillionUsd

  return {
    inputTokens,
    outputTokens,
    estimatedUsd,
    rate,
    rateSourceDate: PRICING_SOURCE_DATE,
  }
}

/** 화면 표기. 아주 작은 금액을 "0" 으로 보여주면 무료처럼 읽힌다 — 그 경우만 별도 처리. */
export function formatUsd(amount: number): string {
  if (amount === 0) return "$0"
  if (amount < 0.01) return "<$0.01"
  return `$${amount.toFixed(2)}`
}

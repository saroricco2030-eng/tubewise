import "server-only"

import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"

import { estimateCost, type CostEstimate } from "./cost"
import { buildExtractionPrompt, prepareTranscript } from "./prompts"
import { KnowledgeExtractionSchema, type KnowledgeExtraction } from "./schemas"

/**
 * Claude 호출 경로.
 *
 * 이전 버전에서 바뀐 것:
 *  · 모델 ID 가 `claude-sonnet-4-5-20250514` 였다. 존재하지 않는 문자열이라 400 으로 죽는다.
 *  · 마크다운 코드펜스를 정규식으로 벗기고 JSON.parse 하던 자리를 structured outputs 로 대체.
 *  · `message.content[0]` 를 텍스트로 가정했다. thinking 블록이 앞에 오면 빈 문자열이 된다.
 *  · **스트리밍으로 바꿨다.** max_tokens 16,000 을 논스트리밍으로 요청하면 긴 자막에서
 *    HTTP 타임아웃에 걸린다. 스트리밍은 그 위험이 없다.
 *  · 요청 전에 입력 토큰을 **실측**한다. 추정하지 않는다.
 */

/**
 * 모델 ID 는 날짜 접미어를 붙이지 않는다 — `claude-opus-5` 가 완전한 ID 다.
 * 컨텍스트 1M.
 */
export const EXTRACTION_MODEL = "claude-opus-5"

/** 카드 12장 + 요약 + 노하우까지 담기는 상한. 잘리면 스키마 검증에서 실패한다. */
const MAX_OUTPUT_TOKENS = 16_000

/**
 * SDK 재시도 횟수. 408/409/429/5xx 와 연결 오류를 지수 백오프로 다시 보낸다.
 * 직접 재시도 루프를 짜지 않는 이유: SDK 가 이미 하고 있고, 위에 하나 더 얹으면
 * 실제 시도 횟수가 곱해져 429 를 더 악화시킨다.
 */
const MAX_RETRIES = 3

/** 스트리밍이라 타임아웃이 길어도 안전하다. 긴 강의는 실제로 수 분 걸린다. */
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000

export class AIKeyMissingError extends Error {
  constructor() {
    super(
      "Anthropic API key is not configured. Add one in Settings, or use manual mode to run the prompt elsewhere."
    )
    this.name = "AIKeyMissingError"
  }
}

export class AIRefusalError extends Error {
  readonly category: string | null
  constructor(category: string | null, explanation: string | null) {
    super(
      `Claude declined to process this transcript${category ? ` (${category})` : ""}` +
        (explanation ? `: ${explanation}` : "")
    )
    this.name = "AIRefusalError"
    this.category = category
  }
}

/**
 * `stop_details` 는 API 가 refusal 과 함께 돌려주지만 @anthropic-ai/sdk 0.76.0 의
 * `Message` 타입에는 아직 없다. 있으면 쓰고 없으면 null 로 떨어지게 좁게 읽는다.
 * SDK 가 타입을 추가하면 이 함수를 지우고 `message.stop_details` 를 직접 쓰면 된다.
 */
function readRefusalDetails(message: unknown): [category: string | null, explanation: string | null] {
  const details = (message as { stop_details?: unknown }).stop_details
  if (!details || typeof details !== "object") return [null, null]

  const record = details as Record<string, unknown>
  return [
    typeof record.category === "string" ? record.category : null,
    typeof record.explanation === "string" ? record.explanation : null,
  ]
}

function createClient(apiKey: string) {
  return new Anthropic({
    apiKey,
    maxRetries: MAX_RETRIES,
    timeout: REQUEST_TIMEOUT_MS, // TypeScript SDK 는 밀리초 단위다
  })
}

function resolveApiKey(userKey?: string | null): string {
  const key = userKey?.trim() || process.env.ANTHROPIC_API_KEY
  if (!key) throw new AIKeyMissingError()
  return key
}

/** 사용자에게 보여줄 오류로 바꾼다. 좁은 것부터. */
function toUserFacingError(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) {
    return new Error("The configured Anthropic API key was rejected. Check it in Settings.")
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new Error("Anthropic rate limit reached. Wait a moment and retry this video.")
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new Error(`Anthropic rejected the request: ${error.message}`)
  }
  return error
}

export interface PreflightResult {
  inputTokens: number
  /** 출력은 아직 일어나지 않았다. 상한을 그대로 쓴 **최악 추정**이다. */
  worstCaseCost: CostEstimate
  wasTranscriptTruncated: boolean
  originalCharacterCount: number
}

/**
 * 요청을 보내기 전에 입력 토큰을 **실측**한다.
 *
 * "자막 길이 × 계수" 로 추정하지 않는다. 언어마다 토큰화가 다르고, 그 추정치가
 * 화면에 뜨면 사용자는 그걸 측정치로 읽는다. countTokens 는 같은 토크나이저를 쓴다.
 */
export async function preflight(
  timedText: string,
  videoTitle: string,
  apiKey?: string | null
): Promise<PreflightResult> {
  const client = createClient(resolveApiKey(apiKey))
  const prepared = prepareTranscript(timedText)

  try {
    const counted = await client.messages.countTokens({
      model: EXTRACTION_MODEL,
      messages: [{ role: "user", content: buildExtractionPrompt(videoTitle, prepared.text) }],
    })

    return {
      inputTokens: counted.input_tokens,
      worstCaseCost: estimateCost(counted.input_tokens, MAX_OUTPUT_TOKENS),
      wasTranscriptTruncated: prepared.wasTruncated,
      originalCharacterCount: prepared.originalCharacterCount,
    }
  } catch (error) {
    throw toUserFacingError(error)
  }
}

export interface ExtractionInput {
  timedText: string
  videoTitle: string
  /** 사용자 키. 없으면 서버 환경변수로 떨어진다. 둘 다 없으면 AIKeyMissingError. */
  apiKey?: string | null
}

export interface ExtractionOutput {
  result: KnowledgeExtraction
  modelUsed: string
  wasTranscriptTruncated: boolean
  cost: CostEstimate
}

export async function extractKnowledge(input: ExtractionInput): Promise<ExtractionOutput> {
  const client = createClient(resolveApiKey(input.apiKey))
  const prepared = prepareTranscript(input.timedText)

  try {
    // 스트리밍 + structured outputs. 스키마가 응답 형식을 강제하므로 후처리 파싱이 없다.
    // (server-side fallbacks 는 SDK 0.76.0 타입에 아직 없어 사용하지 않는다 —
    //  거절 처리는 아래 stop_reason 분기가 담당한다.)
    const stream = client.messages.stream({
      model: EXTRACTION_MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [{ role: "user", content: buildExtractionPrompt(input.videoTitle, prepared.text) }],
      output_config: { format: zodOutputFormat(KnowledgeExtractionSchema) },
    })

    const message = await stream.finalMessage()

    if (message.stop_reason === "refusal") {
      throw new AIRefusalError(...readRefusalDetails(message))
    }
    if (message.stop_reason === "max_tokens") {
      // 잘린 JSON 을 억지로 살리지 않는다. 무엇이 잘렸는지 알 수 없기 때문이다.
      throw new Error(
        `Claude hit the ${MAX_OUTPUT_TOKENS}-token output limit before finishing. ` +
          "Try a shorter video or reduce the requested card count."
      )
    }

    const parsed = message.parsed_output
    if (!parsed) {
      throw new Error(
        `Claude returned a response that did not match the extraction schema (stop_reason=${message.stop_reason}).`
      )
    }

    return {
      result: parsed,
      modelUsed: message.model,
      wasTranscriptTruncated: prepared.wasTruncated,
      cost: estimateCost(message.usage.input_tokens, message.usage.output_tokens),
    }
  } catch (error) {
    throw toUserFacingError(error)
  }
}

import { z } from "zod"

/**
 * 모델 출력 스키마. Anthropic structured outputs 로 강제되므로
 * 마크다운 코드펜스를 정규식으로 벗기던 파싱은 더 이상 필요 없다.
 *
 * 스키마가 강제하는 것 중 학습과 직결되는 두 가지:
 *   ① 모든 카드는 자막 원문 인용(sourceQuote)과 초 단위 위치(sourceStartSeconds)를 갖는다.
 *      → 사용자가 근거를 직접 확인할 수 있다. LLM 오류에 대한 유일한 실효 방어선이다.
 *   ② 카드는 Bloom 수준을 선언한다. 선언을 강제하지 않으면 전부 단순 암기로 쏠린다.
 */

export const BLOOM_LEVELS = ["remember", "understand", "apply", "analyze"] as const
export type BloomLevel = (typeof BLOOM_LEVELS)[number]

/** SuperMemo 20 rules 의 minimum information principle — 한 카드 한 사실. */
export const MAX_ANSWER_CHARS = 220
/**
 * 🔴 하한을 1 로 둔다.
 *
 * 예전에는 4 였는데, 프롬프트는 "근거를 댈 수 없으면 카드 수를 줄입니다" 라고 지시했다.
 * 두 규칙이 충돌하면 structured outputs 가 이기므로, 자막이 빈약할 때 모델에게 남는
 * 통과 경로는 **근거 없는 카드를 채워 넣는 것뿐**이었다 — 이 앱이 없애려던 바로 그 실패다.
 *
 * 권장 개수는 프롬프트가 말하고, 스키마는 "최소 한 장" 만 강제한다.
 */
export const MIN_CARDS = 1
/** 프롬프트가 권장하는 개수. 스키마 하한과 다르다 — 권장이지 강제가 아니다. */
export const RECOMMENDED_MIN_CARDS = 4
export const MAX_CARDS = 12

export const LearningCardSchema = z.object({
  question: z
    .string()
    .min(5)
    .max(300)
    .describe("한 가지만 묻는 질문. 두 가지를 물으면 두 장으로 쪼갠다."),
  answer: z
    .string()
    .min(1)
    .max(MAX_ANSWER_CHARS)
    .describe(`정답. ${MAX_ANSWER_CHARS}자 이내의 단일 사실.`),
  sourceQuote: z
    .string()
    .min(10)
    .max(400)
    .describe("이 카드의 근거가 되는 자막 원문. 요약하지 말고 그대로 옮긴다."),
  sourceStartSeconds: z
    .number()
    .int()
    .min(0)
    .describe("sourceQuote 가 나오는 지점의 영상 시작 오프셋(초). 자막의 [초] 표시에서 가져온다."),
  bloomLevel: z.enum(BLOOM_LEVELS).describe("이 질문이 요구하는 인지 수준."),
})

export const KnowHowSchema = z.object({
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(600),
  steps: z.array(z.string().min(1).max(200)).max(8),
})

export const KnowledgeExtractionSchema = z.object({
  title: z.string().min(1).max(160).describe("강의 핵심을 담은 한 줄 제목."),
  summary: z.string().min(1).max(1200).describe("핵심 요약 3~5문장."),
  keyPoints: z.array(z.string().min(1).max(300)).min(3).max(10),
  knowHow: z.array(KnowHowSchema).max(6),
  actionItems: z.array(z.string().min(1).max(240)).max(8),
  suggestedTags: z.array(z.string().min(1).max(40)).min(1).max(5),
  cards: z
    .array(LearningCardSchema)
    .min(MIN_CARDS)
    .max(MAX_CARDS)
    .describe("회상 연습용 문항. 요약을 읽는 것만으로는 학습이 일어나지 않는다."),
})

export type KnowledgeExtraction = z.infer<typeof KnowledgeExtractionSchema>
export type LearningCardDraft = z.infer<typeof LearningCardSchema>
export type KnowHowDraft = z.infer<typeof KnowHowSchema>

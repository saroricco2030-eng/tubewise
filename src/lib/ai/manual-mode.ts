import { buildManualPrompt, prepareTranscript } from "./prompts"
import { KnowledgeExtractionSchema, type KnowledgeExtraction } from "./schemas"

/**
 * 수동 모드 — 사용자가 프롬프트를 다른 AI 에 붙여넣고 결과를 되가져오는 경로.
 *
 * 이전 버전은 JSON 파싱에 실패하면 `{ title: "", summary: rawText.slice(0,500), … }` 를
 * 돌려줬다. 빈 제목과 잘린 원문이 정상 결과와 **같은 모양**으로 저장되고,
 * 지식베이스에는 "제목 없는 500자" 가 성공한 요약처럼 들어앉았다.
 * 실패한 파싱은 결과가 아니다. 던진다.
 */

export interface ManualPromptPackage {
  prompt: string
  videoTitle: string
  transcriptCharacterCount: number
  wasTranscriptTruncated: boolean
}

export function buildManualPromptPackage(
  videoTitle: string,
  timedText: string
): ManualPromptPackage {
  const prepared = prepareTranscript(timedText)
  return {
    prompt: buildManualPrompt(videoTitle, prepared.text),
    videoTitle,
    transcriptCharacterCount: prepared.originalCharacterCount,
    wasTranscriptTruncated: prepared.wasTruncated,
  }
}

export class ManualResultParseError extends Error {
  readonly detail: string
  constructor(detail: string) {
    super(`붙여넣은 응답을 읽지 못했습니다. ${detail}`)
    this.name = "ManualResultParseError"
    this.detail = detail
  }
}

/** 코드펜스로 감싼 JSON, 앞뒤 설명이 붙은 JSON 을 모두 받아준다. */
function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim()
  if (trimmed.length === 0) throw new ManualResultParseError("입력이 비어 있습니다.")

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = fenced ? fenced[1].trim() : trimmed

  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  if (start === -1 || end === -1 || end <= start) {
    throw new ManualResultParseError("JSON 객체를 찾지 못했습니다. { 로 시작하는 응답이어야 합니다.")
  }
  return candidate.slice(start, end + 1)
}

export function parseManualResult(rawText: string): KnowledgeExtraction {
  const jsonText = extractJsonObject(rawText)

  let candidate: unknown
  try {
    candidate = JSON.parse(jsonText)
  } catch (error) {
    throw new ManualResultParseError(
      `JSON 문법 오류: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  const parsed = KnowledgeExtractionSchema.safeParse(candidate)
  if (!parsed.success) {
    // 어느 필드가 왜 틀렸는지 보여준다. "실패했습니다" 만으로는 사용자가 고칠 수 없다.
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join(" / ")
    throw new ManualResultParseError(`형식이 스키마와 다릅니다 — ${issues}`)
  }

  return parsed.data
}

import { buildManualPrompt } from "./prompts"
import type { SummaryResult, ManualModePrompt } from "@/types/ai"

export function generateManualPrompt(
  title: string,
  transcript: string
): ManualModePrompt {
  return {
    prompt: buildManualPrompt(title, transcript),
    videoTitle: title,
    transcriptLength: transcript.length,
  }
}

export function parseManualResult(rawText: string): SummaryResult {
  let jsonStr = rawText.trim()

  // Remove markdown code block if present
  const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (jsonMatch) {
    jsonStr = jsonMatch[1].trim()
  }

  const start = jsonStr.indexOf("{")
  const end = jsonStr.lastIndexOf("}")
  if (start !== -1 && end !== -1) {
    jsonStr = jsonStr.slice(start, end + 1)
    try {
      const parsed = JSON.parse(jsonStr) as SummaryResult
      return {
        title: parsed.title ?? "",
        summary: parsed.summary ?? "",
        keyPoints: parsed.keyPoints ?? [],
        knowHow: parsed.knowHow ?? [],
        actionItems: parsed.actionItems ?? [],
        suggestedTags: parsed.suggestedTags ?? [],
      }
    } catch {
      // Fall through to plaintext parsing
    }
  }

  // Fallback: treat as plaintext summary
  return {
    title: "",
    summary: rawText.slice(0, 500),
    keyPoints: [],
    knowHow: [],
    actionItems: [],
    suggestedTags: [],
  }
}

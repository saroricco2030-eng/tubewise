import Anthropic from "@anthropic-ai/sdk"
import { buildPrompt } from "./prompts"
import type { SummaryResult } from "@/types/ai"

export async function summarizeTranscript(
  transcript: string,
  title: string,
  apiKey?: string
): Promise<SummaryResult> {
  const key = apiKey || process.env.ANTHROPIC_API_KEY
  if (!key) {
    throw new Error("Claude API key is not configured. Use manual mode or add API key in Settings.")
  }

  const client = new Anthropic({ apiKey: key })
  const prompt = buildPrompt(title, transcript)

  const message = await client.messages.create({
    model: "claude-sonnet-4-5-20250514",
    max_tokens: 4096,
    messages: [{ role: "user", content: prompt }],
  })

  const text =
    message.content[0].type === "text" ? message.content[0].text : ""

  return parseResponse(text)
}

function parseResponse(raw: string): SummaryResult {
  // Extract JSON from response (handle potential markdown wrapping)
  let jsonStr = raw.trim()

  // Remove markdown code block if present
  const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (jsonMatch) {
    jsonStr = jsonMatch[1].trim()
  }

  // Find the JSON object
  const start = jsonStr.indexOf("{")
  const end = jsonStr.lastIndexOf("}")
  if (start === -1 || end === -1) {
    throw new Error("Failed to parse AI response: no JSON found")
  }
  jsonStr = jsonStr.slice(start, end + 1)

  const parsed = JSON.parse(jsonStr) as SummaryResult

  // Validate required fields
  if (!parsed.title || !parsed.summary) {
    throw new Error("AI response missing required fields")
  }

  return {
    title: parsed.title,
    summary: parsed.summary,
    keyPoints: parsed.keyPoints ?? [],
    knowHow: parsed.knowHow ?? [],
    actionItems: parsed.actionItems ?? [],
    suggestedTags: parsed.suggestedTags ?? [],
  }
}

export interface SummaryResult {
  title: string
  summary: string
  keyPoints: string[]
  knowHow: KnowHowExtracted[]
  actionItems: string[]
  suggestedTags: string[]
}

export interface KnowHowExtracted {
  title: string
  description: string
  steps?: string[]
}

export interface ManualModePrompt {
  prompt: string
  videoTitle: string
  transcriptLength: number
}

export type AIProvider = "claude" | "manual"

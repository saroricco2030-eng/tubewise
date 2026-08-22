import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { extractKnowledge } from "@/lib/ai/claude"
import type { CostEstimate } from "@/lib/ai/cost"
import { persistExtraction, type PersistOutput, type SourceContext } from "@/lib/knowledge/persist"
import { readUserSecret } from "@/lib/secrets/store"
import { getVideoInfoOrNull } from "@/lib/youtube/data-api"
import { extractTranscript } from "@/lib/youtube/transcript"

/**
 * 영상 하나를 자막 → 지식 → 저장까지 끌고 가는 단일 경로.
 *
 * 단일 추출 화면과 배치 작업이 **같은 코드**를 쓴다. 이전에는 두 경로가 각각
 * 저장 로직을 들고 있었고, 그중 하나(단일 추출)는 videoId 를 넘기지 않아
 * 저장 분기를 아예 타지 않았다 — 화면에는 결과가 보이는데 지식베이스는 비어 있었다.
 */

export interface PipelineOptions {
  preferredLanguage?: string
  knownTitle?: string | null
  /** 배치가 재생목록에서 온 경우에만 채운다. 채널은 영상 메타에서 스스로 알아낸다. */
  playlist?: SourceContext["playlist"]
}

export interface PipelineResult extends PersistOutput {
  videoTitle: string
  transcriptLanguage: string
  isLanguageFallback: boolean
  transcriptCharacterCount: number
  wasTranscriptTruncated: boolean
  cost: CostEstimate
}

export async function runExtractionPipeline(
  supabase: SupabaseClient,
  userId: string,
  youtubeVideoId: string,
  options: PipelineOptions = {}
): Promise<PipelineResult> {
  const [anthropicKey, youtubeKey] = await Promise.all([
    readUserSecret(userId, "anthropic"),
    readUserSecret(userId, "youtube"),
  ])

  const meta = await getVideoInfoOrNull(youtubeVideoId, youtubeKey)
  const videoTitle = meta?.title ?? options.knownTitle?.trim() ?? `YouTube video ${youtubeVideoId}`

  const transcript = await extractTranscript(youtubeVideoId, options.preferredLanguage ?? "ko")

  const extraction = await extractKnowledge({
    timedText: transcript.timedText,
    videoTitle,
    apiKey: anthropicKey,
  })

  const persisted = await persistExtraction(supabase, {
    userId,
    youtubeVideoId,
    videoTitle,
    thumbnailUrl: meta?.thumbnailUrl ?? null,
    publishedAt: meta?.publishedAt || null,
    // 채널은 영상 자신의 메타데이터에서 온다 — 배치·단일 어느 경로든 동일하게 채워진다.
    source: {
      channel:
        meta?.channelId && meta.channelTitle
          ? { channelId: meta.channelId, title: meta.channelTitle }
          : null,
      playlist: options.playlist ?? null,
    },
    transcript,
    extraction: extraction.result,
    modelUsed: extraction.modelUsed,
    isManual: false,
  })

  return {
    ...persisted,
    videoTitle,
    transcriptLanguage: transcript.language,
    isLanguageFallback: transcript.isLanguageFallback,
    transcriptCharacterCount: transcript.fullText.length,
    wasTranscriptTruncated: extraction.wasTranscriptTruncated,
    cost: extraction.cost,
  }
}

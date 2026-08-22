import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { effectiveStartSeconds, verifyCards, type EvidenceReport } from "@/lib/ai/evidence"
import type { KnowledgeExtraction } from "@/lib/ai/schemas"
import { measureTranscript } from "@/lib/youtube/transcript"
import type { TranscriptResult } from "@/types/youtube"

/**
 * 추출 결과를 저장한다. 라우트가 아니라 여기가 저장 규칙의 단일 출처다.
 *
 * 저장이 실패하면 던진다. 이전 코드는 요약 저장 실패를 빈 catch 로 삼키고
 * 작업 항목을 "completed" 로 표시했다 — 사용자는 500편을 처리했다고 보고받고
 * 지식베이스는 비어 있었다.
 */

export interface SourceContext {
  /** 영상이 속한 채널. 없으면 채널 연결을 건너뛴다. */
  channel?: { channelId: string; title: string; thumbnailUrl?: string | null } | null
  /** 배치 작업이 재생목록에서 온 경우에만 채워진다. */
  playlist?: { playlistId: string; title: string } | null
}

export interface PersistInput {
  userId: string
  youtubeVideoId: string
  videoTitle: string
  thumbnailUrl?: string | null
  publishedAt?: string | null
  source?: SourceContext
  transcript: TranscriptResult
  extraction: KnowledgeExtraction
  modelUsed: string
  isManual: boolean
}

export interface PersistOutput {
  videoRowId: string
  summaryRowId: string
  /** 실제로 저장된 영상 제목. 호출부가 화면에 그대로 쓴다. */
  videoTitle: string
  cardsInserted: number
  tagsLinked: number
  evidence: EvidenceReport
}

/** 채널 행을 확보하고 id 를 돌려준다. 실패는 던지지 않는다 — 출처 연결은 부가 정보다. */
async function upsertChannel(
  supabase: SupabaseClient,
  userId: string,
  channel: NonNullable<SourceContext["channel"]>
): Promise<string | null> {
  const { data, error } = await supabase
    .from("channels")
    .upsert(
      {
        user_id: userId,
        channel_id: channel.channelId,
        title: channel.title,
        thumbnail_url: channel.thumbnailUrl ?? null,
      },
      { onConflict: "user_id,channel_id" }
    )
    .select("id")
    .single()

  if (error) {
    // 출처 연결이 안 돼도 요약과 카드는 저장돼야 한다. 다만 조용히 넘기지는 않는다.
    console.warn(`[persist] channel upsert failed (${channel.channelId}): ${error.message}`)
    return null
  }
  return data?.id ?? null
}

async function upsertPlaylist(
  supabase: SupabaseClient,
  userId: string,
  playlist: NonNullable<SourceContext["playlist"]>,
  channelRowId: string | null
): Promise<string | null> {
  const { data, error } = await supabase
    .from("playlists")
    .upsert(
      {
        user_id: userId,
        playlist_id: playlist.playlistId,
        title: playlist.title,
        channel_id: channelRowId,
      },
      { onConflict: "user_id,playlist_id" }
    )
    .select("id")
    .single()

  if (error) {
    console.warn(`[persist] playlist upsert failed (${playlist.playlistId}): ${error.message}`)
    return null
  }
  return data?.id ?? null
}

/**
 * 제안 태그를 실제 tags 행과 summary_tags 연결로 만든다.
 *
 * 001 에서 tags·summary_tags 테이블이 만들어졌지만 아무도 쓰지 않았고, 태그는
 * summaries.suggested_tags JSONB 에만 있었다. JSONB 안의 문자열은 필터도 이름 변경도 안 된다.
 * 둘 다 유지한다 — JSONB 는 "이 요약이 제안받은 태그"의 기록이고,
 * 정규화된 쪽은 "사용자의 태그 체계"다. 나중에 갈릴 수 있으므로 같은 값이 아니다.
 */
async function linkTags(
  supabase: SupabaseClient,
  userId: string,
  summaryId: string,
  tagNames: string[]
): Promise<number> {
  const normalized = Array.from(
    new Set(
      tagNames
        .map((name) => name.trim())
        .filter((name) => name.length > 0 && name.length <= 40)
    )
  )
  if (normalized.length === 0) return 0

  const { data: tagRows, error: tagError } = await supabase
    .from("tags")
    .upsert(
      normalized.map((name) => ({ user_id: userId, name })),
      { onConflict: "user_id,name", ignoreDuplicates: false }
    )
    .select("id")

  if (tagError) {
    console.warn(`[persist] tag upsert failed: ${tagError.message}`)
    return 0
  }

  const links = (tagRows ?? []).map((tag) => ({ summary_id: summaryId, tag_id: tag.id }))
  if (links.length === 0) return 0

  const { error: linkError } = await supabase
    .from("summary_tags")
    .upsert(links, { onConflict: "summary_id,tag_id", ignoreDuplicates: true })

  if (linkError) {
    console.warn(`[persist] summary_tags link failed: ${linkError.message}`)
    return 0
  }
  return links.length
}

export async function persistExtraction(
  supabase: SupabaseClient,
  input: PersistInput
): Promise<PersistOutput> {
  const { userId, youtubeVideoId, videoTitle, transcript, extraction, modelUsed, isManual } = input

  // ① 출처 — 채널·재생목록. 실패해도 아래 저장은 계속된다.
  const channelRowId = input.source?.channel
    ? await upsertChannel(supabase, userId, input.source.channel)
    : null
  const playlistRowId = input.source?.playlist
    ? await upsertPlaylist(supabase, userId, input.source.playlist, channelRowId)
    : null

  // ② video — (user_id, video_id) UNIQUE 가 001 에 있다.
  const { data: video, error: videoError } = await supabase
    .from("videos")
    .upsert(
      {
        user_id: userId,
        video_id: youtubeVideoId,
        title: videoTitle,
        thumbnail_url: input.thumbnailUrl ?? null,
        published_at: input.publishedAt ?? null,
        channel_id: channelRowId,
        playlist_id: playlistRowId,
      },
      { onConflict: "user_id,video_id" }
    )
    .select("id")
    .single()

  if (videoError || !video) {
    throw new Error(`Failed to save video ${youtubeVideoId}: ${videoError?.message ?? "no row"}`)
  }

  // ③ transcript — (video_id, language) UNIQUE 가 001 에 있다.
  //    word_count 에는 공백 토큰 수를, character_count 에는 문자 수를 넣는다.
  //    한국어 자막은 공백이 거의 없어 word_count 만으로는 분량을 판단할 수 없다.
  const measured = measureTranscript(transcript.fullText)
  const { data: transcriptRow, error: transcriptError } = await supabase
    .from("transcripts")
    .upsert(
      {
        video_id: video.id,
        language: transcript.language,
        content: transcript.fullText,
        raw_segments: transcript.segments,
        word_count: measured.whitespaceTokenCount,
        character_count: measured.characterCount,
      },
      { onConflict: "video_id,language" }
    )
    .select("id")
    .single()

  if (transcriptError) {
    throw new Error(`Failed to save transcript for ${youtubeVideoId}: ${transcriptError.message}`)
  }

  // ④ summary — (video_id, user_id) UNIQUE 는 002 에서 추가됐다.
  //    이 제약이 없으면 이 upsert 는 Postgres 42P10 으로 실패한다. 실제로 그랬다.
  const { data: summary, error: summaryError } = await supabase
    .from("summaries")
    .upsert(
      {
        video_id: video.id,
        user_id: userId,
        transcript_id: transcriptRow?.id ?? null,
        title: extraction.title,
        summary: extraction.summary,
        key_points: extraction.keyPoints,
        know_how: extraction.knowHow,
        action_items: extraction.actionItems,
        suggested_tags: extraction.suggestedTags,
        model_used: modelUsed,
        is_manual: isManual,
      },
      { onConflict: "video_id,user_id" }
    )
    .select("id")
    .single()

  if (summaryError || !summary) {
    throw new Error(
      `Failed to save summary for ${youtubeVideoId}: ${summaryError?.message ?? "no row"}`
    )
  }

  const tagsLinked = await linkTags(supabase, userId, summary.id, extraction.suggestedTags)

  // ⑤ cards — 인용이 자막에 실제로 있는지 먼저 확인한다.
  const evidence = verifyCards(
    extraction.cards,
    transcript.segments,
    transcript.totalDurationSeconds || null
  )

  const cardRows = evidence.cards.map((card) => {
    const isVerified = card.evidenceVerdict === "verified"
    return {
      user_id: userId,
      summary_id: summary.id,
      video_id: video.id,
      question: card.question,
      answer: card.answer,
      source_quote: card.sourceQuote,
      source_start_seconds: effectiveStartSeconds(card),
      bloom_level: card.bloomLevel,
      // 근거를 확인하지 못한 카드는 큐에 자동 투입하지 않는다.
      // 버리지도 않는다 — 사용자가 보고 살릴 수 있어야 한다(복습 화면의 보류 목록).
      suspended: !isVerified,
      suspended_reason: isVerified ? null : "evidence_unverified",
    }
  })

  let cardsInserted = 0
  if (cardRows.length > 0) {
    // ignoreDuplicates: 같은 질문이 이미 있으면 건드리지 않는다.
    // 덮어쓰면 그 카드의 복습 일정(ease_factor·interval_days)이 초기화된다.
    const { data: inserted, error: cardsError } = await supabase
      .from("learning_cards")
      .upsert(cardRows, { onConflict: "summary_id,question", ignoreDuplicates: true })
      .select("id")

    if (cardsError) {
      throw new Error(`Failed to save learning cards for ${youtubeVideoId}: ${cardsError.message}`)
    }
    cardsInserted = inserted?.length ?? 0
  }

  return {
    videoRowId: video.id,
    summaryRowId: summary.id,
    // 실제로 저장된 제목. 호출부가 자기 사본을 표시하면 서버가 무엇을 골랐는지 알 수 없다.
    videoTitle,
    cardsInserted,
    tagsLinked,
    evidence,
  }
}

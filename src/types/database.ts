import type { TimedSegment } from "./youtube"

export interface Profile {
  id: string
  preferred_language: string
  /** 003. 하루에 큐에 새로 투입할 신규 카드 수 상한. 제품 결정값 — 표준 근거 없음. */
  daily_new_card_limit: number
  /** 003. 이 횟수 이상 실패하면 카드를 자동 보류한다. 제품 결정값 — 표준 근거 없음. */
  leech_lapse_threshold: number
  created_at: string
  updated_at: string
  // claude_api_key · youtube_api_key 는 002 에서 deprecated 되고 004 에서 값이 비워졌다.
  // 클라이언트 역할은 SELECT 권한이 없으므로 타입에도 두지 않는다 —
  // 타입에 남기면 읽을 수 있다고 착각한다.
}

export interface Channel {
  id: string
  user_id: string
  channel_id: string
  title: string
  thumbnail_url: string | null
  video_count: number
  created_at: string
}

export interface Playlist {
  id: string
  user_id: string
  playlist_id: string
  channel_id: string | null
  title: string
  video_count: number
  created_at: string
}

export interface Video {
  id: string
  user_id: string
  video_id: string
  channel_id: string | null
  playlist_id: string | null
  title: string
  description: string | null
  thumbnail_url: string | null
  duration: string | null
  published_at: string | null
  created_at: string
}

export interface Transcript {
  id: string
  video_id: string
  language: string
  content: string
  /**
   * 저장되는 실제 모양은 `TimedSegment`(types/youtube.ts) 다 — persist.ts 가
   * `transcript.segments` 를 그대로 넣는다. 예전 이 자리에 있던 `TranscriptSegment`
   * ({ start, dur }) 는 DB 내용과 어긋나는 타입이었다.
   */
  raw_segments: TimedSegment[] | null
  /** 공백 분리 토큰 수. 한국어·중국어·일본어에서는 분량을 대표하지 못한다. */
  word_count: number | null
  /** 003. 공백 정규화 후 문자 수. 언어와 무관하게 분량을 비교할 수 있는 값. */
  character_count: number | null
  created_at: string
}

export interface Summary {
  id: string
  video_id: string
  user_id: string
  transcript_id: string | null
  title: string
  summary: string
  key_points: string[] | null
  know_how: KnowHowItem[] | null
  action_items: string[] | null
  suggested_tags: string[] | null
  model_used: string | null
  is_manual: boolean
  created_at: string
  updated_at: string
}

export interface KnowHowItem {
  title: string
  description: string
  steps?: string[]
}

export interface Tag {
  id: string
  user_id: string
  name: string
  color: string
}

export interface SummaryTag {
  summary_id: string
  tag_id: string
}

export type JobType = "single" | "playlist" | "channel" | "bulk"
export type JobStatus = "pending" | "processing" | "completed" | "failed" | "cancelled"
export type JobItemStatus = "pending" | "extracting" | "summarizing" | "completed" | "failed"

export interface ProcessingJob {
  id: string
  user_id: string
  job_type: JobType
  source_url: string
  status: JobStatus
  total_videos: number
  processed_videos: number
  failed_videos: number
  error_message: string | null
  metadata: Record<string, unknown> | null
  started_at: string | null
  completed_at: string | null
  created_at: string
}

export interface JobItem {
  id: string
  job_id: string
  video_id: string | null
  youtube_video_id: string
  title: string | null
  status: JobItemStatus
  step: string | null
  error_message: string | null
  /** 003. Anthropic API 가 보고한 실측값. 추정치가 아니다. */
  input_tokens: number | null
  output_tokens: number | null
  created_at: string
  updated_at: string
}

// 조인 결과 타입.
// `SummaryWithVideo` 가 여기 있었지만 아무도 import 하지 않았고, 조인 필드명이 실제
// 쿼리(`videos`)와 달라(`video`) 쓰는 순간 틀리는 정의였다.
// 살아 있는 정의는 hooks/use-knowledge.ts 에 있다.
export interface JobWithItems extends ProcessingJob {
  job_items: JobItem[]
}

// Supabase Database type for generic client
export interface Database {
  public: {
    Tables: {
      profiles: { Row: Profile; Insert: Partial<Profile> & { id: string }; Update: Partial<Profile> }
      channels: { Row: Channel; Insert: Omit<Channel, "id" | "created_at">; Update: Partial<Channel> }
      playlists: { Row: Playlist; Insert: Omit<Playlist, "id" | "created_at">; Update: Partial<Playlist> }
      videos: { Row: Video; Insert: Omit<Video, "id" | "created_at">; Update: Partial<Video> }
      transcripts: { Row: Transcript; Insert: Omit<Transcript, "id" | "created_at">; Update: Partial<Transcript> }
      summaries: { Row: Summary; Insert: Omit<Summary, "id" | "created_at" | "updated_at">; Update: Partial<Summary> }
      tags: { Row: Tag; Insert: Omit<Tag, "id">; Update: Partial<Tag> }
      summary_tags: { Row: SummaryTag; Insert: SummaryTag; Update: Partial<SummaryTag> }
      processing_jobs: { Row: ProcessingJob; Insert: Omit<ProcessingJob, "id" | "created_at">; Update: Partial<ProcessingJob> }
      job_items: { Row: JobItem; Insert: Omit<JobItem, "id" | "created_at" | "updated_at">; Update: Partial<JobItem> }
    }
  }
}

// ─────────────────────────────────────────────────────────────
// 002 — 회상 연습 레이어 · 시크릿 격리
// ─────────────────────────────────────────────────────────────

export type BloomLevel = "remember" | "understand" | "apply" | "analyze"

/** 003. 카드가 큐에서 빠진 이유. 사유가 다르면 사용자가 할 일도 다르다. */
export type SuspendReason = "evidence_unverified" | "leech" | "manual"

export interface LearningCard {
  id: string
  user_id: string
  summary_id: string
  video_id: string | null
  question: string
  answer: string
  source_quote: string | null
  source_start_seconds: number | null
  bloom_level: BloomLevel
  /** SM-2 상태 — 이름은 알고리즘 원문 용어를 그대로 쓴다. */
  ease_factor: number
  interval_days: number
  repetitions: number
  lapses: number
  due_at: string
  last_reviewed_at: string | null
  /** 003. 최초 복습 시각. "오늘 몇 장을 새로 시작했는가" 를 세는 근거다. */
  first_reviewed_at: string | null
  /** 큐에서 빠진 카드. 이유는 suspended_reason 이 말한다. */
  suspended: boolean
  /** 003. null 이면 보류되지 않은 것이다. */
  suspended_reason: SuspendReason | null
  created_at: string
  updated_at: string
}

export interface CardReview {
  id: string
  card_id: string
  user_id: string
  /** SM-2 quality response, 0..5 */
  quality: number
  elapsed_days: number | null
  interval_before: number
  interval_after: number
  ease_before: number
  ease_after: number
  reviewed_at: string
}

/**
 * 암호문 컬럼은 여기에 없다 — 클라이언트가 읽을 수 없기 때문이다(002 컬럼 권한 회수).
 * 타입에 넣어두면 다음 사람이 읽을 수 있다고 착각한다.
 */
export interface UserSecretStatusRow {
  user_id: string
  anthropic_key_hint: string | null
  youtube_key_hint: string | null
  anthropic_key_set_at: string | null
  youtube_key_set_at: string | null
  created_at: string
  updated_at: string
}

export interface Profile {
  id: string
  claude_api_key: string | null
  youtube_api_key: string | null
  preferred_language: string
  created_at: string
  updated_at: string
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
  raw_segments: TranscriptSegment[] | null
  word_count: number | null
  created_at: string
}

export interface TranscriptSegment {
  start: number
  dur: number
  text: string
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

export type JobType = "single" | "playlist" | "channel"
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
  created_at: string
  updated_at: string
}

// Joined types for queries
export interface SummaryWithVideo extends Summary {
  video: Video
}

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

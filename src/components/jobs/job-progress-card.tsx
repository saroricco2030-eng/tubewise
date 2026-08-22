"use client"

import { memo } from "react"
import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"

interface JobItem {
  id: string
  youtube_video_id: string
  title: string | null
  status: string
  step: string | null
  error_message: string | null
}

interface Job {
  id: string
  job_type: string
  source_url: string
  status: string
  total_videos: number
  processed_videos: number
  failed_videos: number
  metadata: Record<string, unknown> | null
  created_at: string
}

interface JobUsage {
  inputTokens: number
  outputTokens: number
  display: string
  rateSourceDate: string
}

interface JobProgressCardProps {
  job: Job
  items: JobItem[]
  itemsTruncated?: boolean
  usage?: JobUsage
}

// 격 예산: 상태 다섯 개에 색 다섯 개를 주면 액센트가 다섯 곳이 된다.
// 실제로 색이 필요한 것은 **실패** 하나뿐이다 — 나머지는 아이콘 모양과 글자가 이미 구분한다.
const STATUS_ICON: Record<string, React.ReactNode> = {
  completed: <CheckCircle2 className="size-3.5" aria-hidden="true" />,
  extracting: <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />,
  summarizing: <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />,
  failed: <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />,
  pending: <Clock className="size-3.5 text-muted-foreground" aria-hidden="true" />,
}

const STATUS_COLOR: Record<string, string> = {
  failed: "text-destructive",
  cancelled: "text-muted-foreground",
}

/** 화면에 보이지 않는 상태 라벨. 아이콘만으로는 비시각 사용자에게 아무 정보도 없다. */
const STATUS_LABEL: Record<string, string> = {
  pending: "대기",
  extracting: "자막 추출 중",
  summarizing: "지식 추출 중",
  completed: "완료",
  failed: "실패",
}

const JOB_TYPE_LABEL: Record<string, string> = {
  single: "영상 1편",
  bulk: "여러 영상",
  playlist: "재생목록",
  channel: "채널",
}

const JOB_STATUS_LABEL: Record<string, string> = {
  pending: "대기",
  processing: "처리 중",
  completed: "완료",
  failed: "실패",
  cancelled: "취소됨",
}

/**
 * 항목 한 줄.
 *
 * `memo` 만으로는 부족하다 — 폴링 응답은 매번 `res.json()` 이 만든 **새 객체**라
 * 기본 얕은 비교가 항상 불일치하고, 500줄이 3초마다 전부 다시 그려진다.
 * 그래서 값 비교자를 명시한다. 실제로 바뀌는 필드는 status·step·error_message·title 뿐이다.
 */
const JobItemRow = memo(
  function JobItemRow({ item }: { item: JobItem }) {
    return (
      <div className="flex items-center gap-2 rounded px-2 py-1.5 text-xs">
        {STATUS_ICON[item.status] || STATUS_ICON.pending}
        <span className="sr-only">{STATUS_LABEL[item.status] ?? item.status}</span>
        <span className="flex-1 truncate">{item.title || item.youtube_video_id}</span>
        {item.step && item.status !== "completed" && item.status !== "failed" && (
          <span className="shrink-0 text-muted-foreground">{item.step}</span>
        )}
        {item.error_message && (
          <span className="max-w-[200px] shrink-0 truncate text-destructive">
            {item.error_message}
          </span>
        )}
      </div>
    )
  },
  (prev, next) =>
    prev.item.id === next.item.id &&
    prev.item.status === next.item.status &&
    prev.item.step === next.item.step &&
    prev.item.title === next.item.title &&
    prev.item.error_message === next.item.error_message
)

export function JobProgressCard({ job, items, itemsTruncated, usage }: JobProgressCardProps) {
  const progress =
    job.total_videos > 0
      ? Math.round(((job.processed_videos + job.failed_videos) / job.total_videos) * 100)
      : 0

  const metadata = (job.metadata ?? {}) as Record<string, string>
  const jobTitle = metadata.channelTitle || metadata.playlistTitle || job.source_url

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="max-w-[300px] truncate text-sm">{jobTitle}</CardTitle>
          <Badge variant="outline" className={`font-normal ${STATUS_COLOR[job.status] ?? ""}`}>
            {JOB_STATUS_LABEL[job.status] ?? job.status}
          </Badge>
        </div>

        {/*
          🔴 live region 은 **집계 한 줄**에 건다.
          예전에는 수백 줄짜리 항목 목록 전체에 걸어서, 3초마다 스크린리더가 목록을
          다시 읽으려 했다 — 정작 사용자가 알아야 할 "몇 개 끝났는가" 는 live 밖이었다.
        */}
        <div
          className="flex items-center gap-2 text-xs text-muted-foreground"
          aria-live="polite"
          aria-atomic="true"
        >
          <span>{JOB_TYPE_LABEL[job.job_type] ?? job.job_type}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {job.processed_videos}/{job.total_videos} 완료
            {job.failed_videos > 0 && ` · ${job.failed_videos} 실패`}
          </span>
        </div>

        <Progress value={progress} className="h-2" aria-label="작업 진행률" />

        {usage && usage.inputTokens > 0 && (
          <p className="text-xs text-muted-foreground tabular-nums">
            여기까지 입력 {usage.inputTokens.toLocaleString("ko-KR")} · 출력{" "}
            {usage.outputTokens.toLocaleString("ko-KR")} 토큰 · 추정 {usage.display}
            <span className="ml-1">({usage.rateSourceDate} 단가 기준)</span>
          </p>
        )}
      </CardHeader>

      <CardContent className="space-y-2 pt-0">
        {/* 스크롤 컨테이너는 tabIndex 가 없으면 키보드로 스크롤할 수 없다 (WCAG 2.1.1). */}
        <ScrollArea className="h-48">
          <div
            tabIndex={0}
            role="region"
            aria-label="작업 항목 목록"
            className="space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {items.map((item) => (
              <JobItemRow key={item.id} item={item} />
            ))}
          </div>
        </ScrollArea>

        {itemsTruncated && (
          <p className="text-xs text-muted-foreground">
            항목이 많아 일부만 표시합니다. 진행률과 완료·실패 수는 전체 기준입니다.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

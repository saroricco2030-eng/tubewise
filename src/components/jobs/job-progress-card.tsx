"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { CheckCircle2, Loader2, AlertCircle, Clock } from "lucide-react"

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

interface JobProgressCardProps {
  job: Job
  items: JobItem[]
}

const STATUS_ICON: Record<string, React.ReactNode> = {
  completed: <CheckCircle2 className="size-3.5 text-emerald-500" />,
  extracting: <Loader2 className="size-3.5 text-blue-500 animate-spin" />,
  summarizing: <Loader2 className="size-3.5 text-primary animate-spin" />,
  failed: <AlertCircle className="size-3.5 text-destructive" />,
  pending: <Clock className="size-3.5 text-muted-foreground" />,
}

const STATUS_COLOR: Record<string, string> = {
  completed: "text-emerald-600 bg-emerald-500/10",
  processing: "text-blue-600 bg-blue-500/10",
  pending: "text-muted-foreground bg-muted",
  failed: "text-destructive bg-destructive/10",
  cancelled: "text-muted-foreground bg-muted",
}

export function JobProgressCard({ job, items }: JobProgressCardProps) {
  const progress = job.total_videos > 0
    ? Math.round(((job.processed_videos + job.failed_videos) / job.total_videos) * 100)
    : 0

  const jobTitle = (job.metadata as Record<string, string>)?.channelTitle
    || (job.metadata as Record<string, string>)?.playlistTitle
    || job.source_url

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm truncate max-w-[300px]">
            {jobTitle}
          </CardTitle>
          <Badge variant="outline" className={STATUS_COLOR[job.status] || ""}>
            {job.status}
          </Badge>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{job.job_type}</span>
          <span>-</span>
          <span>
            {job.processed_videos}/{job.total_videos} completed
            {job.failed_videos > 0 && `, ${job.failed_videos} failed`}
          </span>
        </div>
        <Progress value={progress} className="h-2" />
      </CardHeader>

      <CardContent className="pt-0">
        <ScrollArea className="h-48">
          <div className="space-y-1">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-xs"
              >
                {STATUS_ICON[item.status] || STATUS_ICON.pending}
                <span className="flex-1 truncate">
                  {item.title || item.youtube_video_id}
                </span>
                {item.step && item.status !== "completed" && item.status !== "failed" && (
                  <span className="text-muted-foreground shrink-0">{item.step}</span>
                )}
                {item.error_message && (
                  <span className="text-destructive shrink-0 max-w-[200px] truncate">
                    {item.error_message}
                  </span>
                )}
              </div>
            ))}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}

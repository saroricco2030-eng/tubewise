"use client"

import { useState } from "react"
import { Header } from "@/components/layout/header"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { JobProgressCard } from "@/components/jobs/job-progress-card"
import { useJobPolling, useJobsList } from "@/hooks/use-jobs"
import { Loader2, Plus, ListVideo } from "lucide-react"
import { toast } from "sonner"

export default function JobsPage() {
  const [url, setUrl] = useState("")
  const [creating, setCreating] = useState(false)
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const { jobs, loading, refresh } = useJobsList()
  const { detail: activeDetail, isPolling } = useJobPolling(activeJobId)

  const handleCreateJob = async () => {
    if (!url.trim()) return
    setCreating(true)
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || "Failed to create job")
      }
      const data = await res.json()
      setActiveJobId(data.job.id)
      setUrl("")
      toast.success(`Job created: ${data.videoCount} videos queued`)
      refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create job")
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <Header title="Batch Jobs" description="Process channels & playlists" />
      <div className="flex-1 space-y-6 p-6">
        {/* New job input */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Start New Batch Job</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Input
                placeholder="Paste channel or playlist URL..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCreateJob()
                }}
                className="flex-1"
              />
              <Button onClick={handleCreateJob} disabled={creating || !url.trim()} className="gap-2">
                {creating ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                Create Job
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Active job progress */}
        {activeDetail && (
          <div>
            <h3 className="text-sm font-medium mb-2 flex items-center gap-2">
              {isPolling && <Loader2 className="size-3.5 animate-spin text-primary" />}
              Active Job
            </h3>
            <JobProgressCard job={activeDetail.job} items={activeDetail.items} />
          </div>
        )}

        {/* Job history */}
        <div>
          <h3 className="text-sm font-medium mb-3">Job History</h3>
          {loading && (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          )}

          {!loading && jobs.length === 0 && (
            <div className="flex flex-col items-center py-16 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                <ListVideo className="size-5 text-muted-foreground" />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                No batch jobs yet. Paste a channel or playlist URL above.
              </p>
            </div>
          )}

          {!loading && jobs.length > 0 && (
            <div className="space-y-3">
              {jobs.map((job) => (
                <Card
                  key={job.id}
                  className="cursor-pointer hover:bg-accent/50 transition-colors"
                  onClick={() => setActiveJobId(job.id)}
                >
                  <CardContent className="flex items-center gap-4 p-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {(job.metadata as Record<string, string>)?.channelTitle
                          || (job.metadata as Record<string, string>)?.playlistTitle
                          || job.source_url}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {job.processed_videos}/{job.total_videos} videos -
                        {" "}{new Date(job.created_at).toLocaleDateString("ko-KR")}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        job.status === "completed"
                          ? "text-emerald-600 bg-emerald-500/10"
                          : job.status === "processing"
                          ? "text-blue-600 bg-blue-500/10"
                          : job.status === "failed"
                          ? "text-destructive bg-destructive/10"
                          : ""
                      }
                    >
                      {job.status}
                    </Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

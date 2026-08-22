"use client"

import { useState } from "react"
import { AlertCircle, ListVideo, Loader2, Plus } from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
import { JobProgressCard } from "@/components/jobs/job-progress-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useJobPolling, useJobsList } from "@/hooks/use-jobs"

export default function JobsPage() {
  const [url, setUrl] = useState("")
  const [isCreating, setIsCreating] = useState(false)
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const { jobs, loading, error: listError, refresh } = useJobsList()
  const { detail: activeDetail, isPolling, error: pollError, retry } = useJobPolling(activeJobId)

  async function handleCreateJob() {
    if (!url.trim()) return
    setIsCreating(true)
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `작업을 만들지 못했습니다 (${res.status})`)

      setActiveJobId(body.job.id)
      setUrl("")
      toast.success(`${body.videoCount}개 영상을 큐에 넣었습니다`)
      // 조용한 절단은 "전부 처리됨" 으로 읽힌다. 별도 안내로 띄운다.
      if (body.truncatedToLimit) {
        toast.warning(`상한 ${body.limit}개까지만 큐에 넣었습니다. 나머지는 포함되지 않았습니다.`)
      }
      refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "작업을 만들지 못했습니다")
    } finally {
      setIsCreating(false)
    }
  }

  return (
    <>
      <Header title="일괄 처리" description="채널·재생목록 처리" />

      <div className="w-full max-w-3xl flex-1 space-y-6 p-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">새 작업</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input
                aria-label="채널 또는 재생목록 URL"
                placeholder="채널 또는 재생목록 URL 붙여넣기…"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleCreateJob()
                }}
                className="flex-1"
              />
              <Button
                onClick={() => void handleCreateJob()}
                disabled={isCreating || !url.trim()}
                className="gap-2 shrink-0"
              >
                {isCreating ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
                시작
              </Button>
            </div>
            {/* 구조적 한계를 화면이 말한다. 사용자가 탭을 닫으면 실제로 멈춘다. */}
            <p className="text-xs text-muted-foreground">
              처리는 이 탭이 열려 있는 동안에만 진행됩니다. 탭을 닫으면 남은 영상은 대기 상태로
              남고, 다시 열어 작업을 선택하면 이어서 진행합니다.
            </p>
          </CardContent>
        </Card>

        {/* 🔴 오류 카드가 `activeDetail &&` 안에 있으면, **첫 요청부터 실패했을 때**
            detail 이 null 이라 아무것도 렌더되지 않는다 — 작업을 선택했는데 화면이
            비어 있고 폴링은 멈춘 상태가 된다. 오류는 detail 과 무관하게 보여야 한다. */}
        {activeJobId && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-medium">
              {isPolling && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              진행 중인 작업
            </h2>

            {pollError && (
              <Card className="border-destructive/40">
                <CardContent className="flex items-start gap-3 p-4">
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-medium">진행 상황 갱신이 멈췄습니다</p>
                    <p className="mt-1 text-sm text-muted-foreground">{pollError}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      작업이 실패했다는 뜻은 아닙니다 — 갱신 요청이 실패한 상태입니다.
                    </p>
                    {/* 예전에는 `setActiveJobId(같은 값)` 이라 React 가 bail out 해
                        버튼이 아무 일도 하지 않았다. 별도 트리거가 필요하다. */}
                    <Button variant="outline" size="sm" className="mt-2" onClick={retry}>
                      다시 시도
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {activeDetail ? (
              <JobProgressCard
                job={activeDetail.job}
                items={activeDetail.items}
                usage={activeDetail.usage}
                itemsTruncated={activeDetail.itemsTruncated}
              />
            ) : (
              !pollError && <Skeleton className="h-56" />
            )}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-sm font-medium">작업 기록</h2>

          {loading && (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-20" />
              ))}
            </div>
          )}

          {!loading && listError && (
            <Card className="border-destructive/40">
              <CardContent className="flex items-start gap-3 p-4">
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0 text-destructive"
                  aria-hidden="true"
                />
                <div className="space-y-2">
                  <p className="text-sm font-medium">작업 목록을 불러오지 못했습니다</p>
                  <p className="text-sm text-muted-foreground">{listError}</p>
                  <p className="text-sm text-muted-foreground">
                    작업이 없다는 뜻이 아닙니다.
                  </p>
                  <Button variant="outline" size="sm" onClick={refresh}>
                    다시 시도
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {!loading && !listError && jobs.length === 0 && (
            <div className="flex flex-col items-center py-16 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                <ListVideo className="size-5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                아직 작업이 없습니다. 위에 채널이나 재생목록 URL 을 붙여넣으세요.
              </p>
            </div>
          )}

          {!loading && !listError && jobs.length > 0 && (
            <ul className="space-y-3">
              {jobs.map((job) => {
                const metadata = (job.metadata ?? {}) as Record<string, string>
                const label =
                  metadata.channelTitle || metadata.playlistTitle || job.source_url
                return (
                  <li key={job.id}>
                    {/* 예전에는 Card(div) 에 onClick 만 붙어 있어 키보드로 도달·활성화가
                        불가능했다. 진행 중 작업을 여는 유일한 경로다 (WCAG 2.1.1 / 4.1.2). */}
                    <button
                      type="button"
                      onClick={() => setActiveJobId(job.id)}
                      aria-pressed={activeJobId === job.id}
                      className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                    <Card className="transition-colors hover:bg-accent/50">
                      <CardContent className="flex items-center gap-4 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{label}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                            {job.processed_videos}/{job.total_videos} 완료
                            {job.failed_videos > 0 && ` · ${job.failed_videos} 실패`} ·{" "}
                            {new Date(job.created_at).toLocaleDateString("ko-KR")}
                          </p>
                          {job.error_message && (
                            <p className="mt-1 text-xs text-destructive">{job.error_message}</p>
                          )}
                        </div>
                        <Badge variant="outline" className="shrink-0 font-normal">
                          {job.status}
                        </Badge>
                      </CardContent>
                    </Card>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

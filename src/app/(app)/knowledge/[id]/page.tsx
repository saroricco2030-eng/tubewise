"use client"

import { useCallback, useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Brain,
  Copy,
  Download,
  Loader2,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { describeSuspendReason } from "@/lib/learning/suspension"
import type { KnowHowItem, LearningCard, Summary, Transcript, Video } from "@/types/database"

/**
 * 요약 상세.
 *
 * 격 예산 사용량: 액센트 0/2 (이 화면에는 Primary CTA 가 하나뿐이며 복습으로 보내는 링크다)
 * · 폰트 크기 4/5 · 굵기 2/3 · 구분선 1/2
 * 이전 화면은 섹션마다 아이콘 색을 달리해(primary·emerald·amber·blue) 액센트가 4곳이었다.
 * 섹션들은 서로 더 중요하지 않다 — 색으로 서열을 만들 이유가 없었다.
 *
 * 고친 동작: 조회 실패와 "없는 요약" 을 구분한다. 예전에는 오류를 버리고
 * 둘 다 "Summary not found" 로 렌더했다.
 */

interface DeleteImpact {
  willDelete: { summaries: number; learningCards: number; cardReviews: number }
  willKeep: { videos: number; transcripts: string }
}

interface DetailData {
  summary: Summary
  video: Video | null
  transcript: Transcript | null
  cards: LearningCard[]
  /** 삭제 확인 문구에 쓸 영향 범위. 열 때 함께 받아 두면 삭제 시점에 왕복이 없다. */
  deleteImpact: DeleteImpact
}

function formatTimestamp(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

export default function KnowledgeDetailPage() {
  const params = useParams()
  const summaryId = typeof params.id === "string" ? params.id : ""

  const [data, setData] = useState<DetailData | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // 재시도는 토큰을 올려 effect 를 다시 돌린다. 상태 변경을 effect 본문에서
  // 동기적으로 하지 않기 위한 형태다 — 그 패턴은 연쇄 렌더를 만든다.
  const [reloadToken, setReloadToken] = useState(0)
  const reload = useCallback(() => setReloadToken((token) => token + 1), [])
  const [isDeleting, setIsDeleting] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const router = useRouter()

  /**
   * 요약 삭제. 되돌릴 수 없으므로 **무엇이 함께 사라지는지 세어 보여주고** 확인을 받는다.
   * "1건 삭제하시겠습니까" 는 사용자가 문항과 복습 이력이 딸려간다는 것을 모르게 만든다.
   */
  const deleteSummary = useCallback(async () => {
    if (!data) return

    setIsDeleting(true)
    try {
      const res = await fetch(`/api/summaries/${summaryId}`, { method: "DELETE" })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "삭제하지 못했습니다")

      if (body.verified === false) {
        toast.warning(
          `삭제했지만 확인하지 못했습니다: ${body.note ?? "고아 데이터가 남아 있을 수 있습니다"}`
        )
      } else {
        toast.success(
          `삭제했습니다 — 요약 ${body.deleted.summaries} · 문항 ${body.deleted.learningCards} · 복습 기록 ${body.deleted.cardReviews}`
        )
      }
      router.push("/knowledge")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "삭제하지 못했습니다")
    } finally {
      setIsDeleting(false)
      setIsDeleteOpen(false)
    }
  }, [data, summaryId, router])

  useEffect(() => {
    if (!summaryId) return
    let cancelled = false

    void (async () => {
      try {
        // 브라우저 Supabase 클라이언트 대신 서버 라우트를 쓴다 — 그 클라이언트 하나 때문에
        // 이 라우트가 199 kB 청크를 추가로 받고 있었고, 데이터 접근 경로도 둘로 갈려 있었다.
        const res = await fetch(`/api/summaries/${summaryId}`)
        if (cancelled) return

        if (res.status === 404) {
          setStatus("missing")
          return
        }
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          setErrorMessage(body?.error ?? `요약을 불러오지 못했습니다 (${res.status})`)
          setStatus("error")
          return
        }

        setData({
          summary: body.summary as Summary,
          video: (body.video as Video | null) ?? null,
          transcript: (body.transcript as Transcript | null) ?? null,
          cards: (body.cards as LearningCard[] | null) ?? [],
          deleteImpact: body.deleteImpact as DeleteImpact,
        })
        setErrorMessage(body.cardsError ?? null)
        setStatus("ready")
      } catch (cause) {
        if (cancelled) return
        setErrorMessage(cause instanceof Error ? cause.message : "요약을 불러오지 못했습니다")
        setStatus("error")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [summaryId, reloadToken])

  const exportMarkdown = () => {
    if (!data) return
    const { summary, cards } = data
    const knowHow = (summary.know_how ?? []) as KnowHowItem[]

    const sections = [
      `# ${summary.title}`,
      "",
      "## 요약",
      summary.summary,
      "",
      "## 핵심 포인트",
      ...(summary.key_points ?? []).map((point) => `- ${point}`),
      "",
      "## 노하우",
      ...knowHow.flatMap((item) => [
        `### ${item.title}`,
        item.description,
        ...(item.steps ?? []).map((step) => `  - ${step}`),
        "",
      ]),
      "## 실행 항목",
      ...(summary.action_items ?? []).map((item) => `- [ ] ${item}`),
      "",
      "## 회상 문항",
      ...cards.flatMap((card) => [
        `**Q.** ${card.question}`,
        `**A.** ${card.answer}`,
        card.source_quote ? `> ${card.source_quote}` : "",
        "",
      ]),
      "---",
      `*TubeWise · ${new Date(summary.created_at).toLocaleDateString("ko-KR")}*`,
    ]

    // 결과를 기다리지 않고 성공을 말하면, 권한 거부·비보안 컨텍스트에서 실패해도
    // 사용자는 복사됐다고 믿는다.
    navigator.clipboard.writeText(sections.join("\n")).then(
      () => toast.success("마크다운을 복사했습니다"),
      () => toast.error("클립보드에 접근하지 못했습니다. 브라우저 권한을 확인해 주세요.")
    )
  }

  if (status === "loading") {
    return (
      <>
        <Header title="불러오는 중…" />
        <div className="space-y-4 p-6" aria-busy="true">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
      </>
    )
  }

  if (status === "error") {
    return (
      <>
        <Header title="불러오지 못함" />
        <div className="p-6">
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-6">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">요약을 불러오지 못했습니다</p>
                  <p className="mt-1 text-sm text-muted-foreground">{errorMessage}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    삭제된 요약이라는 뜻이 아닙니다.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={reload}>
                    다시 시도
                  </Button>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/knowledge">목록으로</Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </>
    )
  }

  if (status === "missing" || !data) {
    return (
      <>
        <Header title="찾을 수 없음" />
        <div className="flex flex-col items-center justify-center py-20">
          <p className="text-sm text-muted-foreground">그런 요약이 없습니다.</p>
          <Button asChild className="mt-4">
            <Link href="/knowledge">지식베이스로</Link>
          </Button>
        </div>
      </>
    )
  }

  const { summary, video, transcript, cards } = data
  const knowHow = (summary.know_how ?? []) as KnowHowItem[]
  const keyPoints = (summary.key_points ?? []) as string[]
  const actionItems = (summary.action_items ?? []) as string[]
  const tags = (summary.suggested_tags ?? []) as string[]
  const activeCards = cards.filter((card) => !card.suspended)
  const suspendedCards = cards.filter((card) => card.suspended)

  return (
    <>
      <Header title={summary.title}>
        <Button variant="outline" size="sm" asChild>
          <Link href="/knowledge" className="gap-1.5">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            목록
          </Link>
        </Button>
        <Button variant="outline" size="sm" onClick={exportMarkdown} className="gap-1.5">
          <Download className="size-3.5" aria-hidden="true" />
          MD 복사
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsDeleteOpen(true)}
          disabled={isDeleting}
          className="gap-1.5 text-destructive hover:text-destructive"
          aria-label="이 요약 삭제"
        >
          {isDeleting ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Trash2 className="size-3.5" aria-hidden="true" />
          )}
          삭제
        </Button>
      </Header>

      <ConfirmDialog
        open={isDeleteOpen}
        onOpenChange={setIsDeleteOpen}
        title={`"${data.summary.title}" 를 영구히 삭제합니다`}
        confirmLabel="영구히 삭제"
        isBusy={isDeleting}
        onConfirm={() => void deleteSummary()}
        description={
          <>
            <p>함께 사라지는 것</p>
            <ul className="ml-4 list-disc">
              <li>요약 {data.deleteImpact.willDelete.summaries}건</li>
              <li>회상 문항 {data.deleteImpact.willDelete.learningCards}장</li>
              <li>복습 기록 {data.deleteImpact.willDelete.cardReviews}건</li>
            </ul>
            <p>남는 것 — 영상과 자막 (다시 추출할 때 재사용됩니다)</p>
            <p className="font-medium text-destructive">되돌릴 수 없습니다.</p>
          </>
        }
      />

      <div className="w-full max-w-3xl flex-1 space-y-6 p-6">
        {video && (
          <div className="flex items-start gap-4">
            {video.thumbnail_url && (
              <Image
                src={video.thumbnail_url}
                alt=""
                width={160}
                height={90}
                className="aspect-video w-40 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="space-y-1">
              <h2 className="text-base font-medium">{video.title}</h2>
              <p className="text-sm text-muted-foreground">
                {video.published_at
                  ? new Date(video.published_at).toLocaleDateString("ko-KR")
                  : ""}
              </p>
              <Badge variant="outline" className="font-normal">
                {summary.is_manual ? "수동" : (summary.model_used ?? "AI")}
              </Badge>
            </div>
          </div>
        )}

        {/* 복습이 먼저 온다 — 요약을 다시 읽는 것보다 여기가 남는다. */}
        {activeCards.length > 0 && (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="text-sm font-medium tabular-nums">
                  회상 문항 {activeCards.length}장
                </p>
                <p className="text-sm text-muted-foreground">
                  자막 근거와 영상 시각이 함께 저장돼 있습니다.
                </p>
              </div>
              <Button asChild className="gap-2">
                <Link href="/review">
                  <Brain className="size-4" aria-hidden="true" />
                  복습하기
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}

        <Section title="요약">
          <p className="text-sm leading-relaxed">{summary.summary}</p>
        </Section>

        {keyPoints.length > 0 && (
          <Section title="핵심 포인트">
            <ol className="space-y-2">
              {keyPoints.map((point, index) => (
                <li key={index} className="flex gap-3 text-sm">
                  <span className="w-4 shrink-0 text-right text-muted-foreground tabular-nums">
                    {index + 1}
                  </span>
                  {point}
                </li>
              ))}
            </ol>
          </Section>
        )}

        {knowHow.length > 0 && (
          <Section title="노하우">
            <div className="space-y-3">
              {knowHow.map((item, index) => (
                <div key={index} className="space-y-2 rounded-lg border p-4">
                  <h4 className="text-sm font-medium">{item.title}</h4>
                  <p className="text-sm text-muted-foreground">{item.description}</p>
                  {item.steps && item.steps.length > 0 && (
                    <ol className="ml-4 list-decimal space-y-1 text-sm text-muted-foreground">
                      {item.steps.map((step, stepIndex) => (
                        <li key={stepIndex}>{step}</li>
                      ))}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {actionItems.length > 0 && (
          <Section title="실행 항목">
            <ul className="space-y-2">
              {actionItems.map((item, index) => (
                <li key={index} className="flex gap-2 text-sm">
                  <span className="shrink-0 text-muted-foreground">·</span>
                  {item}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {cards.length > 0 && (
          <Section title={`회상 문항 ${cards.length}장`}>
            <div className="space-y-3">
              {cards.map((card) => (
                <div
                  key={card.id}
                  className={`space-y-2 rounded-lg border p-4 ${
                    card.suspended ? "border-dashed opacity-70" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                      {card.bloom_level}
                    </Badge>
                    {card.suspended && (
                      <span className="text-xs text-muted-foreground">
                        {describeSuspendReason(card.suspended_reason).label} — 복습 큐에서 보류됨
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium">{card.question}</p>
                  {/*
                    🔴 질문과 답을 같이 띄우면 인출(retrieval)이 일어나지 않는다 — 읽는 순간
                    "안다" 는 느낌만 남고 기억은 강해지지 않는다(유창성 착각). 그래서 답은
                    접어두고, 펼치는 행위를 사용자가 하게 만든다. `<details>` 는 JS 없이
                    키보드·스크린리더에서 모두 동작한다.
                  */}
                  <details className="group">
                    <summary className="cursor-pointer list-none text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      답 보기
                    </summary>
                    <p className="mt-2 text-sm text-muted-foreground">{card.answer}</p>
                  </details>
                  {card.source_quote && (
                    <div className="border-t pt-2">
                      <p className="text-sm italic text-muted-foreground">
                        “{card.source_quote}”
                      </p>
                      {video?.video_id && card.source_start_seconds !== null && (
                        <a
                          href={`https://www.youtube.com/watch?v=${video.video_id}&t=${card.source_start_seconds}s`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                        >
                          {formatTimestamp(card.source_start_seconds)} 지점
                          <ArrowUpRight className="size-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {suspendedCards.length > 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                보류 {suspendedCards.length}장은 복습 큐에서 빠진 문항입니다. 사유는 각 문항에 적혀 있습니다.
                자동 생성 문항은 그럴듯하면서 틀릴 수 있어, 근거를 확인하지 못한 것은 큐에 넣지 않습니다.
              </p>
            )}
          </Section>
        )}

        {errorMessage && (
          <p className="text-sm text-muted-foreground">
            회상 문항을 불러오는 중 문제가 있었습니다: {errorMessage}
          </p>
        )}

        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag, index) => (
              <Badge key={index} variant="secondary" className="font-normal">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        {transcript && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium">원본 자막</CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    navigator.clipboard.writeText(transcript.content).then(
                      () => toast.success("자막을 복사했습니다"),
                      () => toast.error("클립보드에 접근하지 못했습니다.")
                    )
                  }}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  복사
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {/* 스크롤 컨테이너는 tabIndex 가 없으면 키보드로 스크롤할 수 없다 (WCAG 2.1.1). */}
              <div
                tabIndex={0}
                role="region"
                aria-label="원본 자막"
                className="max-h-64 overflow-auto rounded-lg bg-muted/50 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {transcript.content}
                </p>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

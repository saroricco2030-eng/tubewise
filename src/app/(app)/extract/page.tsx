"use client"

import { useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useRouter } from "next/navigation"
import dynamic from "next/dynamic"
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
// 수동 모드는 Anthropic 키가 없을 때만 열리는 예외 경로다. radix Dialog 를 포함한
// 이 컴포넌트를 정적으로 import 하면 그 예외를 위해 모든 방문자가 값을 치른다.
const ManualModeDialog = dynamic(
  () => import("@/components/extract/manual-mode-dialog").then((m) => m.ManualModeDialog),
  { ssr: false }
)
import { UrlInputForm } from "@/components/extract/url-input-form"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { ParsedYouTubeURL } from "@/types/youtube"

/**
 * 단일 영상 추출 화면.
 *
 * 이전 화면의 치명적 결함: 요약 API 를 videoId 없이 호출해 저장 분기를 타지 않았다.
 * 화면에는 결과가 뜨고 지식베이스에는 아무것도 없었다.
 *
 * 새로 들어간 단계: **확인(preflight)**. 자막을 가져와 입력 토큰을 실측한 뒤,
 * 사용자가 진행 여부를 정한다. 긴 강의 하나가 얼마를 쓰는지 모르고 누르게 두지 않는다.
 */

type Phase = "idle" | "checking" | "ready" | "working" | "done" | "error"

interface Preflight {
  videoId: string
  videoTitle: string
  thumbnailUrl: string | null
  transcript: {
    language: string
    isLanguageFallback: boolean
    characterCount: number
    totalDurationSeconds: number
    wasTranscriptTruncated: boolean
  }
  inputTokens: number
  worstCase: { display: string; rateSourceDate: string; outputTokens: number }
}

interface DoneState {
  summaryId: string
  videoTitle: string
  cardsInserted: number
  verifiedCount: number
  unverifiedCount: number
  transcriptLanguage: string
  isLanguageFallback: boolean
  wasTranscriptTruncated: boolean
  costDisplay: string
  inputTokens: number
  outputTokens: number
}

interface ManualState {
  videoId: string
  /** null = 제목을 모른다. 자리표시자를 만들면 모델이 뽑은 진짜 제목을 덮어쓴다. */
  videoTitle: string | null
  prompt: string
}

function formatDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return "길이 미상"
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.round((totalSeconds % 3600) / 60)
  return hours > 0 ? `${hours}시간 ${minutes}분` : `${minutes}분`
}

export default function ExtractPage() {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>("idle")
  const [message, setMessage] = useState("")
  const [preflight, setPreflight] = useState<Preflight | null>(null)
  const [done, setDone] = useState<DoneState | null>(null)
  const [manual, setManual] = useState<ManualState | null>(null)
  const [isManualOpen, setIsManualOpen] = useState(false)

  async function openManualMode(videoId: string) {
    const res = await fetch("/api/youtube/transcript", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, withManualPrompt: true }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.manualPrompt) {
      throw new Error(body?.error ?? "수동 모드 프롬프트를 만들지 못했습니다")
    }
    // 🔴 예전에는 여기서 `YouTube video ${videoId}` 를 만들어 넣었다. 서버는
    // `videoTitle?.trim() || extraction.title` 로 고르는데 자리표시자가 항상 truthy 라,
    // 모델이 뽑은 **진짜 제목이 한 번도 저장되지 않았다.** 모르면 null 로 둔다.
    setManual({ videoId, videoTitle: null, prompt: body.manualPrompt })
    setIsManualOpen(true)
  }

  /** 여러 URL 은 배치 작업 큐로 보낸다 — 브라우저에서 순차 처리하는 두 번째 경로를 만들지 않는다. */
  async function submitAsBatch(parsedUrls: ParsedYouTubeURL[]) {
    setPhase("working")
    setMessage(`${parsedUrls.length}개 URL 을 일괄 처리 큐에 등록하는 중입니다…`)
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: parsedUrls.map((entry) => entry.originalUrl) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `작업을 만들지 못했습니다 (${res.status})`)

      const notes: string[] = []
      if (body.rejectedCount > 0) notes.push(`영상이 아닌 URL ${body.rejectedCount}개 제외`)
      if (body.duplicateCount > 0) notes.push(`중복 ${body.duplicateCount}개 제거`)
      toast.success(
        `${body.videoCount}개 영상을 큐에 넣었습니다${notes.length > 0 ? ` (${notes.join(" · ")})` : ""}`
      )
      router.push("/jobs")
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "작업을 만들지 못했습니다"
      setPhase("error")
      setMessage(text)
      toast.error(text)
    }
  }

  async function handleSubmit(parsedUrls: ParsedYouTubeURL[]) {
    if (parsedUrls.length > 1) {
      await submitAsBatch(parsedUrls)
      return
    }

    const parsed = parsedUrls[0]
    if (!parsed) return

    if (parsed.type === "channel" || parsed.type === "playlist") {
      toast.info("채널·재생목록은 일괄 처리 화면에서 등록해 주세요")
      router.push("/jobs")
      return
    }
    if (parsed.type !== "video" || !parsed.videoId) return

    setPhase("checking")
    setDone(null)
    setPreflight(null)
    setMessage("자막을 가져와 분량과 비용을 재는 중입니다…")

    try {
      const res = await fetch("/api/extract/preflight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: parsed.originalUrl }),
      })
      const body = await res.json().catch(() => null)

      if (!res.ok) {
        const error: string = body?.error ?? `확인에 실패했습니다 (${res.status})`
        if (error.includes("API key")) {
          setPhase("idle")
          setMessage("")
          await openManualMode(parsed.videoId)
          return
        }
        throw new Error(error)
      }

      setPreflight(body as Preflight)
      setPhase("ready")
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "확인에 실패했습니다"
      setPhase("error")
      setMessage(text)
      toast.error(text)
    }
  }

  async function runExtraction() {
    if (!preflight) return
    setPhase("working")
    setMessage("지식과 회상 문항을 만드는 중입니다. 영상 길이에 따라 몇 분 걸릴 수 있습니다.")

    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${preflight.videoId}` }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `추출에 실패했습니다 (${res.status})`)

      setDone({
        summaryId: body.summaryRowId,
        videoTitle: body.videoTitle,
        cardsInserted: body.cardsInserted,
        verifiedCount: body.evidence?.verifiedCount ?? 0,
        unverifiedCount: body.evidence?.unverifiedCount ?? 0,
        transcriptLanguage: body.transcriptLanguage,
        isLanguageFallback: body.isLanguageFallback,
        wasTranscriptTruncated: body.wasTranscriptTruncated,
        costDisplay: body.cost?.display ?? "—",
        inputTokens: body.cost?.inputTokens ?? 0,
        outputTokens: body.cost?.outputTokens ?? 0,
      })
      setPhase("done")
      toast.success("지식베이스에 저장했습니다")
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "추출에 실패했습니다"
      setPhase("error")
      setMessage(text)
      toast.error(text)
    }
  }

  async function handleManualSubmit(rawResult: string) {
    if (!manual) return
    setIsManualOpen(false)
    setPhase("working")
    setMessage("붙여넣은 결과를 검증하고 저장하는 중입니다…")

    try {
      const res = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: manual.videoId,
          manualResult: rawResult,
          // 사용자가 직접 적은 제목만 보낸다. 없으면 보내지 않아 모델 제목이 이긴다.
          ...(manual.videoTitle ? { videoTitle: manual.videoTitle } : {}),
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "저장하지 못했습니다")

      setDone({
        summaryId: body.summaryRowId,
        // 서버가 실제로 저장한 제목을 그대로 보여준다 — 화면이 다른 이름을 지어내지 않는다.
        videoTitle: body.videoTitle ?? manual.videoTitle ?? manual.videoId,
        cardsInserted: body.cardsInserted ?? 0,
        verifiedCount: body.evidence?.verifiedCount ?? 0,
        unverifiedCount: body.evidence?.unverifiedCount ?? 0,
        transcriptLanguage: "manual",
        isLanguageFallback: false,
        wasTranscriptTruncated: false,
        costDisplay: "$0",
        inputTokens: 0,
        outputTokens: 0,
      })
      setPhase("done")
      toast.success("수동 결과를 저장했습니다")
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "저장하지 못했습니다"
      setPhase("error")
      setMessage(text)
      toast.error(text)
    }
  }

  const isBusy = phase === "checking" || phase === "working"

  return (
    <>
      <Header title="추출" description="YouTube 영상에서 지식과 회상 문항 만들기" />

      <div className="w-full max-w-3xl flex-1 space-y-6 p-6">
        <UrlInputForm onSubmit={handleSubmit} isProcessing={isBusy} />

        {isBusy && (
          <Card>
            <CardContent className="flex items-start gap-3 p-4">
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">{message}</p>
            </CardContent>
          </Card>
        )}

        {phase === "error" && (
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-4">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="space-y-2">
                <p className="text-sm font-medium">추출하지 못했습니다</p>
                <p className="text-sm text-muted-foreground">{message}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 확인 단계 — 실측값을 보여주고 사용자가 결정한다. */}
        {phase === "ready" && preflight && (
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="flex items-start gap-4">
                {preflight.thumbnailUrl && (
                  <Image
                    src={preflight.thumbnailUrl}
                    alt=""
                    width={160}
                    height={90}
                    className="aspect-video w-32 shrink-0 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium">{preflight.videoTitle}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {formatDuration(preflight.transcript.totalDurationSeconds)} ·{" "}
                    자막 {preflight.transcript.characterCount.toLocaleString("ko-KR")}자 ·{" "}
                    {preflight.transcript.language}
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-4 text-sm">
                <dt className="text-muted-foreground">입력 토큰 (실측)</dt>
                <dd className="text-right tabular-nums">
                  {preflight.inputTokens.toLocaleString("ko-KR")}
                </dd>
                <dt className="text-muted-foreground">최대 비용 (추정)</dt>
                <dd className="text-right tabular-nums">{preflight.worstCase.display}</dd>
              </dl>

              <p className="text-xs text-muted-foreground">
                토큰 수는 API 가 실제로 센 값입니다. 금액은 {preflight.worstCase.rateSourceDate}{" "}
                기준 단가로 계산한 <strong>추정치</strong>이며, 출력 토큰을 상한(
                {preflight.worstCase.outputTokens.toLocaleString("ko-KR")})으로 잡은 최악값입니다.
                실제 비용은 대개 이보다 적습니다.
              </p>

              {(preflight.transcript.wasTranscriptTruncated ||
                preflight.transcript.isLanguageFallback) && (
                <ul className="space-y-1 border-t pt-3 text-sm text-muted-foreground">
                  {preflight.transcript.wasTranscriptTruncated && (
                    <li>자막이 길어 앞부분만 분석합니다. 뒷부분 내용은 반영되지 않습니다.</li>
                  )}
                  {preflight.transcript.isLanguageFallback && (
                    <li>
                      요청한 언어의 자막이 없어 {preflight.transcript.language} 자막을 사용합니다.
                    </li>
                  )}
                </ul>
              )}

              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button onClick={() => void runExtraction()} className="gap-2">
                  진행
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setPreflight(null)
                    setPhase("idle")
                  }}
                >
                  취소
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {phase === "done" && done && (
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">{done.videoTitle}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    회상 문항 {done.cardsInserted}장 · 근거 확인 {done.verifiedCount}장
                    {done.unverifiedCount > 0 && ` · 보류 ${done.unverifiedCount}장`}
                  </p>
                  {done.inputTokens > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      입력 {done.inputTokens.toLocaleString("ko-KR")} · 출력{" "}
                      {done.outputTokens.toLocaleString("ko-KR")} 토큰 · 추정 {done.costDisplay}
                    </p>
                  )}
                </div>
              </div>

              {(done.wasTranscriptTruncated || done.isLanguageFallback) && (
                <ul className="space-y-1 border-t pt-3 text-sm text-muted-foreground">
                  {done.wasTranscriptTruncated && (
                    <li>자막이 길어 앞부분만 분석했습니다. 뒷부분 내용은 반영되지 않았습니다.</li>
                  )}
                  {done.isLanguageFallback && (
                    <li>요청한 언어의 자막이 없어 {done.transcriptLanguage} 자막을 사용했습니다.</li>
                  )}
                </ul>
              )}

              {done.unverifiedCount > 0 && (
                <p className="border-t pt-3 text-sm text-muted-foreground">
                  자막에서 인용 근거를 찾지 못한 문항 {done.unverifiedCount}장은 복습 큐에서
                  보류했습니다. 근거 없는 문항은 틀렸을 가능성이 높습니다 —{" "}
                  <Link href="/review/suspended" className="underline underline-offset-2">
                    보류 목록에서 확인
                  </Link>
                  할 수 있습니다.
                </p>
              )}

              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button asChild className="gap-2">
                  <Link href="/review">
                    바로 복습하기
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/knowledge/${done.summaryId}`}>요약 보기</Link>
                </Button>
              </div>

              <p className="text-xs text-muted-foreground">
                요약을 읽는 것만으로는 남지 않습니다. 회상 연습이 학습이 일어나는 지점입니다.
              </p>
            </CardContent>
          </Card>
        )}

        {phase === "idle" && (
          <Card className="border-dashed">
            <CardContent className="flex items-start gap-3 p-4">
              <Sparkles
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm text-muted-foreground">
                영상 하나에서 요약·노하우·실행 항목과 함께 회상 문항이 만들어집니다. 각 문항은
                자막 원문 인용과 영상 시각을 함께 저장해 근거를 직접 확인할 수 있습니다.
                진행 전에 분량과 예상 비용을 먼저 보여드립니다.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <ManualModeDialog
        open={isManualOpen}
        onOpenChange={setIsManualOpen}
        prompt={manual?.prompt ?? ""}
        videoTitle={manual?.videoTitle ?? ""}
        onSubmitResult={handleManualSubmit}
      />
    </>
  )
}

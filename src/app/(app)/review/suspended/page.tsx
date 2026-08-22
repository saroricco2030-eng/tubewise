"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowLeft, ArrowUpRight, RotateCcw, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { SUSPEND_COPY } from "@/lib/learning/suspension"
import type { BloomLevel, SuspendReason } from "@/types/database"

/**
 * 보류 카드 관리.
 *
 * 왜 이 화면이 필요한가: 근거를 확인하지 못한 카드를 큐에서 빼는 것까지는 옳지만,
 * 되살릴 경로가 없으면 그건 보류가 아니라 조용한 삭제다. 사용자가 원문을 보고
 * 판단할 수 있어야 "보류" 라는 말이 참이 된다.
 */

interface SuspendedCard {
  id: string
  question: string
  answer: string
  source_quote: string | null
  source_start_seconds: number | null
  bloom_level: BloomLevel
  lapses: number
  suspended_reason: SuspendReason | null
  summary_id: string
  videos: { video_id: string; title: string } | null
}

const REASON_COPY = SUSPEND_COPY

const FILTERS: Array<{ value: SuspendReason | "all"; label: string }> = [
  { value: "all", label: "전체" },
  { value: "evidence_unverified", label: "근거 미확인" },
  { value: "leech", label: "반복 실패" },
  { value: "manual", label: "직접 보류" },
]

export default function SuspendedCardsPage() {
  const [cards, setCards] = useState<SuspendedCard[]>([])
  const [filter, setFilter] = useState<SuspendReason | "all">("all")
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  /** 삭제 확인 대상. null 이면 대화상자가 닫혀 있다. */
  const [pendingDelete, setPendingDelete] = useState<SuspendedCard | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const params = filter === "all" ? "" : `?reason=${filter}`
        const res = await fetch(`/api/cards/suspended${params}`)
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(body?.error ?? `보류 카드를 불러오지 못했습니다 (${res.status})`)
        }
        const data = await res.json()
        if (cancelled) return
        setCards(data.cards ?? [])
        setError(null)
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "보류 카드를 불러오지 못했습니다")
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [filter, reloadToken])

  async function restore(cardId: string) {
    setBusyId(cardId)
    try {
      const res = await fetch(`/api/cards/${cardId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unsuspend" }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? "되살리지 못했습니다")
      }
      setCards((current) => current.filter((card) => card.id !== cardId))
      toast.success("복습 큐로 되돌렸습니다")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "되살리지 못했습니다")
    } finally {
      setBusyId(null)
    }
  }

  async function remove(card: SuspendedCard) {
    // 되돌릴 수 없다. 무엇이 함께 사라지는지 말하고 확인을 받는다.
    setBusyId(card.id)
    try {
      const res = await fetch(`/api/cards/${card.id}`, { method: "DELETE" })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "삭제하지 못했습니다")

      setCards((current) => current.filter((entry) => entry.id !== card.id))
      toast.success(
        `삭제했습니다 — 문항 ${body.deleted.cards} · 복습 기록 ${body.deleted.cardReviews}`
      )
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "삭제하지 못했습니다")
    } finally {
      setBusyId(null)
      setPendingDelete(null)
    }
  }

  return (
    <>
      <Header title="보류 카드" description="큐에서 빠져 있는 문항">
        <Button variant="outline" size="sm" asChild>
          <Link href="/review" className="gap-1.5">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            복습으로
          </Link>
        </Button>
      </Header>

      <div className="mx-auto w-full max-w-3xl flex-1 space-y-4 p-6">
        <div className="flex flex-wrap gap-2" role="group" aria-label="보류 사유 필터">
          {FILTERS.map((entry) => (
            <Button
              key={entry.value}
              variant={filter === entry.value ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setFilter(entry.value)}
              aria-pressed={filter === entry.value}
            >
              {entry.label}
            </Button>
          ))}
        </div>

        {isLoading && (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-32" />
            ))}
          </div>
        )}

        {!isLoading && error && (
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-4">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="space-y-2">
                <p className="text-sm font-medium">보류 카드를 불러오지 못했습니다</p>
                <p className="text-sm text-muted-foreground">{error}</p>
                <p className="text-sm text-muted-foreground">보류 카드가 없다는 뜻이 아닙니다.</p>
                <Button variant="outline" size="sm" onClick={reload}>
                  다시 시도
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!isLoading && !error && cards.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {filter === "all" ? "보류된 카드가 없습니다." : "이 사유로 보류된 카드가 없습니다."}
          </p>
        )}

        {!isLoading && !error && cards.length > 0 && (
          <ul className="space-y-3">
            {cards.map((card) => {
              const reason = card.suspended_reason ? REASON_COPY[card.suspended_reason] : null
              return (
                <li key={card.id}>
                  <Card className="border-dashed">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                          {card.bloom_level}
                        </Badge>
                        {reason && (
                          <span className="text-xs text-muted-foreground">{reason.label}</span>
                        )}
                        {card.lapses > 0 && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            실패 {card.lapses}회
                          </span>
                        )}
                      </div>

                      <div>
                        <p className="text-sm font-medium">{card.question}</p>
                        <p className="mt-1 text-sm text-muted-foreground">{card.answer}</p>
                      </div>

                      {reason && (
                        <p className="text-xs text-muted-foreground">{reason.what}</p>
                      )}

                      {card.source_quote && (
                        <div className="border-t pt-2">
                          <p className="text-sm italic text-muted-foreground">
                            “{card.source_quote}”
                          </p>
                          {card.videos?.video_id && card.source_start_seconds !== null && (
                            <a
                              href={`https://www.youtube.com/watch?v=${card.videos.video_id}&t=${card.source_start_seconds}s`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              영상에서 원문 확인
                              <ArrowUpRight className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 border-t pt-3">
                        <Button
                          size="sm"
                          onClick={() => void restore(card.id)}
                          disabled={busyId === card.id}
                          className="gap-1.5"
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          복습 큐로 되돌리기
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPendingDelete(card)}
                          disabled={busyId === card.id}
                          className="gap-1.5 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          삭제
                        </Button>
                        <Button size="sm" variant="ghost" asChild>
                          <Link href={`/knowledge/${card.summary_id}`}>요약 열기</Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
        title="이 문항을 영구히 삭제합니다"
        confirmLabel="영구히 삭제"
        isBusy={pendingDelete !== null && busyId === pendingDelete.id}
        onConfirm={() => {
          if (pendingDelete) void remove(pendingDelete)
        }}
        description={
          <>
            <p className="italic">“{pendingDelete?.question}”</p>
            <p>이 문항의 복습 기록도 함께 사라집니다.</p>
            <p className="font-medium text-destructive">되돌릴 수 없습니다.</p>
          </>
        }
      />
    </>
  )
}

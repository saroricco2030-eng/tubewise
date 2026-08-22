"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { SESSION_REPEAT_QUALITY, type ReviewQuality } from "@/lib/learning/sm2"
import type { BloomLevel } from "@/types/database"

export interface ReviewCard {
  id: string
  question: string
  answer: string
  source_quote: string | null
  source_start_seconds: number | null
  bloom_level: BloomLevel
  interval_days: number
  repetitions: number
  lapses: number
  last_reviewed_at: string | null
  summary_id: string
  videos: { video_id: string; title: string } | null
}

export interface ReviewStats {
  dueNow: number
  newAvailable: number
  total: number
  dueNext7Days: number
  reviewedToday: number
  recentReviewCount: number
  recentPassCount: number
  suspended: {
    total: number
    evidenceUnverified: number
    leech: number
    manual: number
    /** 사유가 기록되지 않은 보류. 합계 − 사유별 합 이다. */
    other: number
  }
}

export interface QueuePlanInfo {
  dailyNewCardLimit: number
  newCardsStartedToday: number
  newCardsRemainingToday: number
}

export interface GradeOutcome {
  intervalDays: number
  dueAt: string
  repeatInSession: boolean
  becameLeech: boolean
  leechThreshold: number
  /** 복습 기록이 저장됐는가. false 면 통계에서 빠지고 되돌릴 수도 없다. */
  reviewLogged: boolean
  reviewLogError: string | null
}

const QUEUE_SIZE = 20

/** 사용자의 로컬 하루 시작. 서버가 UTC 자정을 쓰면 한국에서는 오전 9시에 날짜가 바뀐다. */
function localDayStartIso(): string {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
}

/**
 * 복습 세션 상태.
 *
 * SM-2 원문 step 7 — 세션 끝에 q < 4 인 항목을 다시 돌린다. 그래서 채점된 카드가
 * 바로 사라지지 않고 큐 뒤로 돌아간다. DB 일정(due_at)과는 별개의 층이다.
 *
 * 되돌리기: 마지막으로 채점한 카드 하나만 되돌릴 수 있다. 여러 단계 스택을 두지 않은 이유는
 * 되돌리기가 DB 상태를 바꾸기 때문이다 — 깊은 스택은 "어디까지 되돌려졌는지" 를 사용자가
 * 추적할 수 없게 만든다.
 */
export function useReviewSession() {
  const [queue, setQueue] = useState<ReviewCard[]>([])
  const [stats, setStats] = useState<ReviewStats | null>(null)
  const [plan, setPlan] = useState<QueuePlanInfo | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [gradedCount, setGradedCount] = useState(0)
  const [lastGraded, setLastGraded] = useState<ReviewCard | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const params = new URLSearchParams({
          limit: String(QUEUE_SIZE),
          dayStart: localDayStartIso(),
        })
        const res = await fetch(`/api/cards?${params}`)
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(body?.error ?? `복습 큐를 불러오지 못했습니다 (${res.status})`)
        }
        const data = await res.json()
        if (cancelled) return
        setQueue(data.cards ?? [])
        setStats(data.stats ?? null)
        setPlan(data.plan ?? null)
        setError(null)
      } catch (cause) {
        // 읽기 실패를 "복습할 카드가 없음" 으로 렌더하지 않는다.
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "복습 큐를 불러오지 못했습니다")
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [reloadToken])

  const grade = useCallback(
    async (card: ReviewCard, quality: ReviewQuality): Promise<GradeOutcome> => {
      const res = await fetch("/api/cards/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardId: card.id, quality }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? `채점을 저장하지 못했습니다 (${res.status})`)
      }
      const outcome = (await res.json()) as GradeOutcome

      setGradedCount((count) => count + 1)
      setLastGraded(card)
      setQueue((current) => {
        const rest = current.filter((entry) => entry.id !== card.id)
        // q < 4 는 세션 안에서 다시 만난다 — 단, leech 로 보류됐으면 나오지 않는다.
        const repeats = !outcome.becameLeech && quality < SESSION_REPEAT_QUALITY
        return repeats ? [...rest, card] : rest
      })

      return outcome
    },
    []
  )

  const undoLast = useCallback(async (): Promise<void> => {
    if (!lastGraded) throw new Error("되돌릴 채점이 없습니다")

    const res = await fetch("/api/cards/review/undo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardId: lastGraded.id }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      throw new Error(body?.error ?? `되돌리지 못했습니다 (${res.status})`)
    }

    setGradedCount((count) => Math.max(0, count - 1))
    setQueue((current) =>
      current.some((entry) => entry.id === lastGraded.id) ? current : [lastGraded, ...current]
    )
    setLastGraded(null)
  }, [lastGraded])

  const accuracy = useMemo(() => {
    if (!stats || stats.recentReviewCount === 0) return null
    return stats.recentPassCount / stats.recentReviewCount
  }, [stats])

  return {
    current: queue[0] ?? null,
    remaining: queue.length,
    gradedCount,
    canUndo: lastGraded !== null,
    stats,
    plan,
    accuracy,
    isLoading,
    error,
    grade,
    undoLast,
    reload,
  }
}

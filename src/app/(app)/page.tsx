"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowRight, BookOpen, Brain, Download, ListVideo } from "lucide-react"

import { Header } from "@/components/layout/header"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * 대시보드.
 *
 * 격 예산 사용량: 액센트 1/2 (Primary CTA 한 곳) · 폰트 크기 4/5 · 굵기 2/3 · 구분선 1/2
 * 이전 화면은 파랑·초록·호박 아이콘 배경을 각 카드에 하나씩 두고 primary 까지 써서
 * 액센트가 4곳이었다. 색이 많다고 정보가 늘지는 않는다.
 *
 * 히어로는 "지금 복습할 카드 수" 다. 숫자에 액센트를 쓰지 않고 크기로만 세운다.
 */

interface Stats {
  dueNow: number
  newAvailable: number
  total: number
  dueNext7Days: number
  reviewedToday: number
  recentReviewCount: number
  recentPassCount: number
  suspended: { total: number; evidenceUnverified: number; leech: number; manual: number }
}

interface Plan {
  dailyNewCardLimit: number
  newCardsStartedToday: number
  newCardsRemainingToday: number
}

const QUICK_ACTIONS = [
  { title: "추출", description: "영상 하나에서 지식과 문항 만들기", href: "/extract", icon: Download },
  { title: "지식베이스", description: "저장된 요약과 노하우 훑어보기", href: "/knowledge", icon: BookOpen },
  { title: "일괄 처리", description: "채널·재생목록 한 번에 처리", href: "/jobs", icon: ListVideo },
]

function localDayStartIso(): string {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const params = new URLSearchParams({ limit: "1", dayStart: localDayStartIso() })
        const res = await fetch(`/api/cards?${params}`)
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(body?.error ?? `상태를 불러오지 못했습니다 (${res.status})`)
        }
        const data = await res.json()
        if (!cancelled) {
          setStats(data.stats)
          setPlan(data.plan)
          setError(null)
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "상태를 불러오지 못했습니다")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const hasCards = stats !== null && stats.total > 0
  const queueSize = stats ? stats.dueNow + Math.min(stats.newAvailable, plan?.newCardsRemainingToday ?? 0) : 0

  return (
    <>
      <Header title="TubeWise" description="보고 끝내지 않는 YouTube 학습" />

      <div className="w-full max-w-4xl flex-1 space-y-8 p-6">
        <section aria-label="복습 현황">
          {error && (
            <Card className="border-destructive/40">
              <CardContent className="flex items-start gap-3 p-4">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium">복습 상태를 확인하지 못했습니다</p>
                  <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    카드가 없다는 뜻이 아닙니다.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          {!error && stats === null && <Skeleton className="h-36" />}

          {!error && stats !== null && (
            <Card>
              <CardContent className="space-y-5 p-6">
                <div className="flex flex-wrap items-end justify-between gap-6">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">지금 복습할 카드</p>
                    {/* 히어로 — 액센트 없이 크기와 명도로 세운다. */}
                    <p className="text-4xl font-semibold leading-none tabular-nums">{queueSize}</p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      만기 {stats.dueNow}
                      {plan && plan.newCardsRemainingToday > 0 && ` · 신규 ${Math.min(stats.newAvailable, plan.newCardsRemainingToday)}`}
                      {" · 전체 "}
                      {stats.total}장
                    </p>
                  </div>

                  {/* Primary CTA — 이 화면에서 액센트를 쓰는 유일한 곳. */}
                  <Button asChild size="lg" className="gap-2">
                    <Link href={hasCards ? "/review" : "/extract"}>
                      <Brain className="size-4" aria-hidden="true" />
                      {queueSize > 0 ? "복습 시작" : hasCards ? "복습 화면 열기" : "첫 영상 추출하기"}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>

                {hasCards && (
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">오늘 복습</dt>
                      <dd className="tabular-nums">{stats.reviewedToday}장</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">최근 7일 정답</dt>
                      {/* 분모를 함께 보여준다. 비율만 보이면 3건 중 2건도 67% 로 읽힌다. */}
                      <dd className="tabular-nums">
                        {stats.recentReviewCount === 0
                          ? "—"
                          : `${stats.recentPassCount}/${stats.recentReviewCount}`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">향후 7일 만기</dt>
                      <dd className="tabular-nums">{stats.dueNext7Days}장</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">보류</dt>
                      <dd className="tabular-nums">
                        {stats.suspended.total > 0 ? (
                          <Link href="/review/suspended" className="underline underline-offset-2">
                            {stats.suspended.total}장
                          </Link>
                        ) : (
                          "0장"
                        )}
                      </dd>
                    </div>
                  </dl>
                )}

                {plan && stats.newAvailable > 0 && plan.newCardsRemainingToday === 0 && (
                  <p className="border-t pt-4 text-sm text-muted-foreground">
                    아직 시작하지 않은 문항이 {stats.newAvailable}장 있지만 오늘 신규 한도(
                    {plan.dailyNewCardLimit}장)를 모두 썼습니다.{" "}
                    <Link href="/settings" className="underline underline-offset-2">
                      설정
                    </Link>
                    에서 바꿀 수 있습니다.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </section>

        <section className="space-y-3" aria-label="바로 가기">
          <h2 className="text-sm font-medium text-muted-foreground">바로 가기</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {QUICK_ACTIONS.map((action) => (
              <Link key={action.href} href={action.href} className="group">
                <Card className="h-full transition-colors hover:bg-accent/50">
                  <CardContent className="space-y-2 p-4">
                    <action.icon
                      className="size-5 text-muted-foreground transition-colors group-hover:text-foreground"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium">{action.title}</p>
                    <p className="text-sm text-muted-foreground">{action.description}</p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </section>

        {!hasCards && !error && stats !== null && (
          <section className="space-y-3" aria-label="시작하기">
            <h2 className="text-sm font-medium text-muted-foreground">시작하기</h2>
            <Card>
              <CardContent className="space-y-3 p-6 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">1.</span> 설정에서 Anthropic API
                  키를 넣습니다. 없으면 수동 모드로도 진행할 수 있습니다.
                </p>
                <p>
                  <span className="font-medium text-foreground">2.</span> 추출 화면에 YouTube 링크를
                  붙여넣습니다. 진행 전에 분량과 예상 비용을 보여드립니다.
                </p>
                <p>
                  <span className="font-medium text-foreground">3.</span> 만들어진 회상 문항을
                  복습합니다. 요약을 다시 읽는 것보다 여기가 남습니다.
                </p>
              </CardContent>
            </Card>
          </section>
        )}
      </div>
    </>
  )
}

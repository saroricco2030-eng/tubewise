"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowUpRight, BookOpen, Check, Loader2, Undo2 } from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { useReviewSession } from "@/hooks/use-review"
import type { ReviewQuality } from "@/lib/learning/sm2"

/**
 * 복습 화면 — 이 앱에서 실제로 학습이 일어나는 유일한 곳.
 *
 * 요약을 읽는 것은 인출(retrieval)이 아니다. 여기서는 답을 보기 **전에** 스스로 떠올리게 하고,
 * 그 다음에야 정답과 자막 근거를 보여준다. 순서를 바꾸면 화면은 같아도 효과는 사라진다.
 *
 * 격 예산 사용량: 액센트 1/2 (Primary CTA 한 곳) · 폰트 크기 4/5 · 굵기 2/3 · 구분선 2/2
 * 히어로(질문)에는 액센트를 쓰지 않는다 — 크기와 명도로 세운다.
 */

/** 채점 버튼 → SM-2 quality. 원문 척도는 0..5 이고, 사람이 고를 수 있는 4단으로 줄인다. */
const GRADE_BUTTONS: Array<{ label: string; hint: string; quality: ReviewQuality; key: string }> = [
  { label: "다시", hint: "떠올리지 못함", quality: 1, key: "1" },
  { label: "어려움", hint: "겨우 떠올림", quality: 3, key: "2" },
  { label: "좋음", hint: "떠올림", quality: 4, key: "3" },
  { label: "쉬움", hint: "즉시 떠올림", quality: 5, key: "4" },
]

function formatTimestamp(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}

function formatNextInterval(days: number): string {
  if (days <= 1) return "내일"
  if (days < 30) return `${days}일 뒤`
  if (days < 365) return `${Math.round(days / 30)}개월 뒤`
  return `${(days / 365).toFixed(1)}년 뒤`
}

export default function ReviewPage() {
  const {
    current,
    remaining,
    gradedCount,
    canUndo,
    stats,
    plan,
    isLoading,
    error,
    grade,
    undoLast,
    reload,
  } = useReviewSession()

  const [isAnswerShown, setIsAnswerShown] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    setIsAnswerShown(false)
  }, [current?.id])

  const handleGrade = useCallback(
    async (quality: ReviewQuality) => {
      if (!current || isBusy) return
      setIsBusy(true)
      try {
        const outcome = await grade(current, quality)
        if (outcome.becameLeech) {
          toast.warning(
            // 문항을 편집하는 기능이 이 앱에 없다. "손봐야 한다" 고 말하면 없는 능력을 약속한다.
            // 실제로 할 수 있는 것(원문 확인 · 되살리기 · 삭제)만 말한다.
            `${outcome.leechThreshold}회 이상 틀려 이 문항을 보류했습니다. ` +
              "보류 목록에서 자막 원문을 확인하고 되살리거나 지울 수 있습니다."
          )
        } else if (!outcome.repeatInSession) {
          toast.success(`다음 복습 — ${formatNextInterval(outcome.intervalDays)}`)
        }
        // 복습 기록 적재 실패는 통계에서 빠지고 되돌리기도 막는다. 조용히 넘기지 않는다.
        if (outcome.reviewLogged === false) {
          toast.warning(outcome.reviewLogError ?? "복습 기록을 저장하지 못했습니다.")
        }
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : "채점을 저장하지 못했습니다")
      } finally {
        setIsBusy(false)
      }
    },
    [current, grade, isBusy]
  )

  const handleUndo = useCallback(async () => {
    if (!canUndo || isBusy) return
    setIsBusy(true)
    try {
      await undoLast()
      toast.success("마지막 채점을 되돌렸습니다")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "되돌리지 못했습니다")
    } finally {
      setIsBusy(false)
    }
  }, [canUndo, isBusy, undoLast])

  // 키보드: Space 로 답 보기, 1~4 로 채점, U 로 되돌리기.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const target = event.target as HTMLElement | null

      // 🔴 텍스트 입력에서는 어떤 단축키도 가로채지 않는다.
      const isTextEntry =
        target !== null &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)
      if (isTextEntry) return

      // 🔴 Enter/Space 만 조작 요소를 비껴간다 — 그 두 키는 **버튼·링크를 활성화하는 키**라,
      // 전역 핸들러가 preventDefault 하면 포커스된 컨트롤이 눌리지 않는다(WCAG 2.1.1).
      //
      // 반대로 숫자(1~4)와 U 는 어떤 컨트롤도 활성화하지 않는다. 이 둘까지 비껴가게 하면
      // **버튼을 한 번 클릭한 뒤 포커스가 거기 남아 모든 단축키가 죽는다** —
      // 라운드 1 수정이 정확히 그 반대 함정을 만들었다.
      const onInteractive =
        target?.closest(
          "a[href], button, [role='button'], [role='menuitem'], [role='tab'], [role='option'], [tabindex]:not([tabindex='-1']), summary"
        ) != null

      if (event.key.toLowerCase() === "u") {
        event.preventDefault()
        void handleUndo()
        return
      }
      if (!isAnswerShown) {
        if (!onInteractive && (event.code === "Space" || event.code === "Enter")) {
          event.preventDefault()
          setIsAnswerShown(true)
        }
        return
      }
      const button = GRADE_BUTTONS.find((b) => b.key === event.key)
      if (button) {
        event.preventDefault()
        void handleGrade(button.quality)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [isAnswerShown, handleGrade, handleUndo])

  const sessionTotal = gradedCount + remaining
  const progressValue = sessionTotal > 0 ? Math.round((gradedCount / sessionTotal) * 100) : 0
  const isNewCard = current?.last_reviewed_at === null

  return (
    <>
      <Header title="복습" description="회상 연습 · 간격 반복">
        {stats && (
          <span className="text-xs text-muted-foreground tabular-nums">
            만기 {stats.dueNow} · 신규 {stats.newAvailable} · 전체 {stats.total}
          </span>
        )}
      </Header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-6">
        {isLoading && (
          <div className="space-y-4">
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-56" />
          </div>
        )}

        {!isLoading && error && (
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-6">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">복습 큐를 불러오지 못했습니다</p>
                  <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    카드가 없는 것이 아니라, 목록을 읽지 못한 상태입니다.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={reload}>
                  다시 시도
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!isLoading && !error && !current && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-muted">
              {gradedCount > 0 ? (
                <Check className="size-7 text-muted-foreground" aria-hidden="true" />
              ) : (
                <BookOpen className="size-7 text-muted-foreground" aria-hidden="true" />
              )}
            </div>
            <h2 className="mt-4 text-lg font-semibold">
              {gradedCount > 0 ? `${gradedCount}장 복습 완료` : "지금 복습할 카드가 없습니다"}
            </h2>

            <div className="mt-2 max-w-md space-y-2 text-sm text-muted-foreground">
              {stats && stats.total === 0 && (
                <p>영상에서 지식을 추출하면 회상 문항이 함께 만들어집니다.</p>
              )}
              {stats && stats.total > 0 && stats.newAvailable > 0 && plan && (
                <p>
                  아직 시작하지 않은 문항이 {stats.newAvailable}장 있지만, 오늘 신규 한도(
                  {plan.dailyNewCardLimit}장)를 모두 썼습니다. 한도는 설정에서 바꿀 수 있습니다.
                </p>
              )}
              {stats && stats.total > 0 && stats.newAvailable === 0 && stats.dueNext7Days > 0 && (
                <p>다음 7일 안에 {stats.dueNext7Days}장이 다시 만기가 됩니다.</p>
              )}
              {stats && stats.suspended.total > 0 && (
                <p>
                  보류 {stats.suspended.total}장 — 근거 미확인 {stats.suspended.evidenceUnverified} ·
                  반복 실패 {stats.suspended.leech} · 직접 보류 {stats.suspended.manual}
                  {stats.suspended.other > 0 && ` · 사유 미기록 ${stats.suspended.other}`}
                </p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href={stats && stats.total === 0 ? "/extract" : "/knowledge"}>
                  {stats && stats.total === 0 ? "지식 추출하러 가기" : "지식베이스 보기"}
                </Link>
              </Button>
              {stats && stats.suspended.total > 0 && (
                <Button asChild variant="outline">
                  <Link href="/review/suspended">보류 카드 {stats.suspended.total}장 보기</Link>
                </Button>
              )}
              {canUndo && (
                <Button variant="outline" onClick={() => void handleUndo()} disabled={isBusy}>
                  <Undo2 className="size-4" aria-hidden="true" />
                  마지막 채점 되돌리기
                </Button>
              )}
            </div>
          </div>
        )}

        {!isLoading && !error && current && (
          <>
            <div className="space-y-2">
              <Progress value={progressValue} className="h-1" aria-label="세션 진행률" />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {gradedCount} / {sessionTotal}
                </span>
                {plan && plan.newCardsRemainingToday >= 0 && (
                  <span className="tabular-nums">
                    오늘 신규 {plan.newCardsStartedToday}/{plan.dailyNewCardLimit}
                  </span>
                )}
              </div>
            </div>

            <Card>
              <CardContent className="space-y-6 p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                    {current.bloom_level}
                  </Badge>
                  {isNewCard ? (
                    <span className="text-xs text-muted-foreground">처음 보는 카드</span>
                  ) : (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {current.repetitions}회차 · 직전 간격 {current.interval_days}일
                      {current.lapses > 0 && ` · 실패 ${current.lapses}회`}
                    </span>
                  )}
                </div>

                {/* 히어로 — 액센트 없이 크기와 명도로만 세운다. */}
                <h2 className="text-xl font-semibold leading-snug">{current.question}</h2>

                {!isAnswerShown ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      답을 보기 전에 소리 내지 않고 스스로 떠올려 보세요. 떠올리는 그 순간이
                      기억을 만듭니다.
                    </p>
                    <Button className="w-full" onClick={() => setIsAnswerShown(true)}>
                      답 보기
                      <kbd className="ml-2 rounded border px-1.5 py-0.5 text-[10px] font-normal">
                        Space
                      </kbd>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="rounded-lg border-l-2 border-foreground/20 pl-4">
                      <p className="text-base leading-relaxed">{current.answer}</p>
                    </div>

                    {current.source_quote && (
                      <div className="space-y-2 border-t pt-4">
                        <div className="flex items-center justify-between gap-2">
                          {/*
                            "근거" 라고만 쓰면 "이 문항이 맞다" 로 읽힌다. 실제로 확인된 것은
                            **이 문장이 자막에 있었다** 는 사실뿐이고, 답이 그 문장에서
                            도출되는지는 기계가 보지 않는다. 라벨이 그 차이를 말해야 한다.
                          */}
                          <p className="text-xs font-medium text-muted-foreground">
                            인용된 자막 원문
                          </p>
                          {current.videos?.video_id && current.source_start_seconds !== null && (
                            <a
                              href={`https://www.youtube.com/watch?v=${current.videos.video_id}&t=${current.source_start_seconds}s`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              {formatTimestamp(current.source_start_seconds)} 지점 열기
                              <ArrowUpRight className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                        <p className="text-sm italic leading-relaxed text-muted-foreground">
                          “{current.source_quote}”
                        </p>
                      </div>
                    )}

                    <div>
                      <p className="mb-2 text-xs text-muted-foreground">얼마나 잘 떠올렸습니까?</p>
                      <div className="grid grid-cols-4 gap-2">
                        {GRADE_BUTTONS.map((button) => (
                          <Button
                            key={button.quality}
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleGrade(button.quality)}
                            className="h-auto flex-col gap-0.5 py-2"
                            aria-label={`${button.label} — ${button.hint}`}
                          >
                            {isBusy ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <>
                                <span className="text-sm font-medium">{button.label}</span>
                                <span className="text-[10px] font-normal text-muted-foreground">
                                  {button.key}
                                </span>
                              </>
                            )}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-muted-foreground">
                인용문이 자막에 있다는 것과 답이 맞다는 것은 다릅니다 — 이상하면 영상에서
                직접 확인하세요.
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleUndo()}
                disabled={!canUndo || isBusy}
                className="shrink-0 gap-1.5"
              >
                <Undo2 className="size-3.5" aria-hidden="true" />
                되돌리기
                <kbd className="rounded border px-1 py-0.5 text-[10px] font-normal">U</kbd>
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  )
}

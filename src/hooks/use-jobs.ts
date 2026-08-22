"use client"

import { useCallback, useEffect, useState } from "react"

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
  error_message: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

interface JobUsage {
  inputTokens: number
  outputTokens: number
  display: string
  rateSourceDate: string
}

interface JobDetail {
  job: Job
  items: JobItem[]
  /** 항목 목록이 서버 상한에 걸렸는가. 화면이 이걸 말하지 않으면 "전부 표시됨" 으로 읽힌다. */
  itemsTruncated?: boolean
  usage?: JobUsage
}

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"])
const POLL_INTERVAL_MS = 3_000

/**
 * 배치 작업 진행 폴링.
 *
 * 고쳐온 이력 — 같은 함수에서 세 번 다른 결함이 나왔다:
 *  ① `setInterval` 을 정리하지 않아 완료 후에도 영원히 폴링했다.
 *  ② 중단 플래그를 `useRef` 로 공유해, jobId 를 바꾸면 **고아 루프가 하나씩 쌓였다** —
 *     각각이 3초마다 옛 작업을 실제로 처리하며 자막을 뽑고 토큰을 썼다.
 *  ③ 타이머는 정리됐지만 **진행 중인 요청**은 그대로 살아 있었다. `/api/jobs/process` 는
 *     자막 추출 + Claude 호출까지 도는 긴 요청이라, 목록에서 작업을 빠르게 여러 번 클릭하면
 *     그만큼의 LLM 추출이 동시에 진행됐다. → AbortController 로 끊는다.
 *
 * ⚠️ 구조적 한계(이번 범위 밖): 처리를 브라우저 탭이 밀고 있다. 탭을 닫으면 작업이 멈춘다.
 *    서버 워커(cron / queue)로 옮기는 것이 정답이며, 그 전까지 화면이 그 사실을 말해야 한다.
 */
interface TaggedState<T> {
  jobId: string
  value: T
}

export function useJobPolling(jobId: string | null) {
  const [detailState, setDetailState] = useState<TaggedState<JobDetail> | null>(null)
  const [errorState, setErrorState] = useState<TaggedState<string> | null>(null)
  /**
   * 재시도 트리거. `setActiveJobId(같은 값)` 은 React 가 bail out 하므로 effect 가 다시 돌지
   * 않는다 — 예전 재시도 버튼이 아무 일도 하지 않았던 이유다.
   */
  const [retryToken, setRetryToken] = useState(0)

  const retry = useCallback(() => {
    setErrorState(null)
    setRetryToken((token) => token + 1)
  }, [])

  useEffect(() => {
    if (!jobId) return

    // 중단 플래그와 컨트롤러는 **이 effect 실행에만 속한다.** 훅 전체가 공유하면
    // 다음 실행이 이전 실행의 플래그를 되돌려 고아 루프를 만든다.
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const controller = new AbortController()

    const stop = () => {
      stopped = true
      if (timer) clearTimeout(timer)
      controller.abort()
    }

    const tick = async () => {
      if (stopped) return
      try {
        // 종료 상태면 처리 요청을 보내지 않는다. 예전에는 완료된 작업을 열어도
        // POST /api/jobs/process 가 나가 aiExtraction 레이트리밋(분당 10회)을 태웠다.
        const known = detailState?.jobId === jobId ? detailState.value.job.status : null
        if (!known || !TERMINAL_STATUSES.has(known)) {
          const processRes = await fetch("/api/jobs/process", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobId }),
            signal: controller.signal,
          })
          if (!processRes.ok) {
            const body = await processRes.json().catch(() => null)
            throw new Error(body?.error ?? `처리 요청에 실패했습니다 (${processRes.status})`)
          }
        }

        if (stopped) return

        const statusRes = await fetch(`/api/jobs?id=${encodeURIComponent(jobId)}`, {
          signal: controller.signal,
        })
        if (!statusRes.ok) {
          const body = await statusRes.json().catch(() => null)
          throw new Error(body?.error ?? `상태 조회에 실패했습니다 (${statusRes.status})`)
        }
        const data = (await statusRes.json()) as JobDetail
        if (stopped) return

        setDetailState({ jobId, value: data })
        setErrorState(null)
        if (TERMINAL_STATUSES.has(data.job.status)) {
          stop()
          return
        }
      } catch (cause) {
        // 우리가 끊은 요청은 오류가 아니다.
        if (stopped || (cause instanceof DOMException && cause.name === "AbortError")) return
        // 실패하는 요청을 3초마다 계속 보내는 것은 복구가 아니라 소음이다. 멈추고 알린다.
        setErrorState({
          jobId,
          value: cause instanceof Error ? cause.message : "작업 상태를 갱신하지 못했습니다",
        })
        stop()
        return
      }
      if (stopped) return
      timer = setTimeout(tick, POLL_INTERVAL_MS)
    }

    void tick()
    return stop
    // detailState 를 deps 에 넣지 않는다 — 넣으면 갱신마다 폴링이 재시작된다.
    // 종료 상태 확인은 최신 값이 아니어도 충분하다(한 틱 늦게 멈출 뿐이다).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, retryToken])

  const detail = detailState?.jobId === jobId ? detailState.value : null
  const error = errorState?.jobId === jobId ? errorState.value : null
  const isPolling =
    jobId !== null && error === null && !(detail && TERMINAL_STATUSES.has(detail.job.status))

  return { detail, isPolling, error, retry }
}

export function useJobsList() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    void (async () => {
      try {
        const res = await fetch("/api/jobs", { signal: controller.signal })
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(body?.error ?? `작업 목록을 불러오지 못했습니다 (${res.status})`)
        }
        const data = await res.json()
        if (cancelled) return
        setJobs(data.jobs ?? [])
        setError(null)
      } catch (cause) {
        if (cancelled || (cause instanceof DOMException && cause.name === "AbortError")) return
        // 실패를 빈 목록으로 렌더하지 않는다. "작업이 없습니다" 는 검증된 0 일 때만 참이다.
        setError(cause instanceof Error ? cause.message : "작업 목록을 불러오지 못했습니다")
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [reloadToken])

  const refresh = useCallback(() => setReloadToken((token) => token + 1), [])

  return { jobs, loading, error, refresh }
}

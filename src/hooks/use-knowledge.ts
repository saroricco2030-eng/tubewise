"use client"

import { useCallback, useState } from "react"
import useSWR from "swr"

import type { Summary, Video } from "@/types/database"

/**
 * 지식베이스 조회.
 *
 * 예전에는 브라우저 Supabase 클라이언트로 DB 를 직접 쳤다. 그 결과 이 화면을 포함한
 * 다섯 라우트가 supabase-js 청크(199.2 kB raw / 53.1 kB gzip, 빌드 산출물 실측)를
 * 추가로 받았고, 같은 앱의 복습·작업 화면은 `/api/*` 를 써서 그 청크가 없었다.
 * 데이터 접근 경로를 하나로 모은다.
 *
 * 그리고 예전에는 24건 상한만 있고 offset 이 없어 **25번째 요약부터 어떤 경로로도
 * 도달할 수 없었다** — 페이지네이션이 아니라 절단이었다.
 */

export interface SummaryWithVideo
  extends Pick<
    Summary,
    "id" | "title" | "summary" | "suggested_tags" | "created_at" | "is_manual" | "model_used"
  > {
  videos: Pick<Video, "video_id" | "title" | "thumbnail_url"> | null
  /** 이 요약에서 나온 카드 수. 목록에서 "복습할 게 있는지" 를 바로 보여준다. */
  learning_cards: Array<{ count: number }>
}

export interface KnowledgeTag {
  id: string
  name: string
  color: string
  summaryCount: number
}

interface KnowledgeFilters {
  search: string
  /** 태그 id. 비어 있으면 필터하지 않는다. */
  tagId: string | null
}

interface KnowledgePage {
  summaries: SummaryWithVideo[]
  page: number
  pageSize: number
  hasMore: boolean
}

async function fetchPage(filters: KnowledgeFilters, page: number): Promise<KnowledgePage> {
  const params = new URLSearchParams({ page: String(page) })
  if (filters.search) params.set("search", filters.search)
  if (filters.tagId) params.set("tagId", filters.tagId)

  const res = await fetch(`/api/summaries?${params}`)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.error ?? `지식베이스를 불러오지 못했습니다 (${res.status})`)
  }
  return (await res.json()) as KnowledgePage
}

export function useKnowledge(filters: KnowledgeFilters) {
  const [page, setPage] = useState(0)
  // 구분자로 NUL 을 쓰는 것은 의도적이다 — 검색어와 태그 id 어느 쪽에도 들어갈 수 없는 바이트라
  // 키가 충돌하지 않는다.
  // 🔴 다만 **원시 바이트를 소스에 직접 넣으면 git 이 이 파일을 바이너리로 분류한다** —
  // diff 가 사라지고(`Bin 1245 -> 3753 bytes`) 병합도 못 한다.
  // 이스케이프 시퀀스로 쓴다 — 런타임 값은 같고 파일은 텍스트로 머문다.
  const filterKey = `${filters.search}\u0000${filters.tagId ?? ""}`

  // 필터가 바뀌면 첫 페이지로 돌아간다. 3페이지를 보다가 검색어를 치면
  // 결과가 없는 3페이지를 보여주는 것이 예전 동작이었을 것이다.
  const [lastFilterKey, setLastFilterKey] = useState(filterKey)
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey)
    setPage(0)
  }

  const { data, error, isLoading, mutate } = useSWR(
    ["knowledge", filterKey, page],
    () => fetchPage(filters, page),
    { revalidateOnFocus: false, dedupingInterval: 2_000, keepPreviousData: true }
  )

  const goToPage = useCallback((next: number) => setPage(Math.max(0, next)), [])

  return {
    summaries: data?.summaries ?? [],
    page,
    hasMore: data?.hasMore ?? false,
    goToPage,
    isLoading,
    /** null 이 아니면 목록이 비어 보이는 이유가 "없음" 이 아니라 "못 읽음" 이다. */
    error: error instanceof Error ? error.message : error ? String(error) : null,
    refresh: mutate,
  }
}

async function fetchTags(): Promise<KnowledgeTag[]> {
  const res = await fetch("/api/tags")
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.error ?? `태그를 불러오지 못했습니다 (${res.status})`)
  }
  const data = await res.json()
  return data.tags ?? []
}

export function useKnowledgeTags() {
  const { data, error, isLoading } = useSWR("knowledge-tags", fetchTags, {
    revalidateOnFocus: false,
  })

  return {
    tags: data ?? [],
    isLoading,
    error: error instanceof Error ? error.message : null,
  }
}

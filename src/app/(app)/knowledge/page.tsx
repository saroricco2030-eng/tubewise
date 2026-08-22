"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, BookOpen } from "lucide-react"

import { Header } from "@/components/layout/header"
import { SearchFilterBar } from "@/components/knowledge/search-filter-bar"
import { SummaryCard } from "@/components/knowledge/summary-card"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useKnowledge, useKnowledgeTags } from "@/hooks/use-knowledge"

const SEARCH_DEBOUNCE_MS = 300

export default function KnowledgePage() {
  const [search, setSearch] = useState("")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [activeTagId, setActiveTagId] = useState<string | null>(null)

  const debouncedSearch = useDebounced(search, SEARCH_DEBOUNCE_MS)
  const { tags } = useKnowledgeTags()
  const { summaries, page, hasMore, goToPage, isLoading, error, refresh } = useKnowledge({
    search: debouncedSearch,
    tagId: activeTagId,
  })

  const activeTagName = tags.find((tag) => tag.id === activeTagId)?.name ?? null
  const hasFilter = debouncedSearch.length > 0 || activeTagId !== null

  const gridClass =
    viewMode === "grid" ? "grid gap-4 md:grid-cols-2 lg:grid-cols-3" : "space-y-3"

  return (
    <>
      <Header title="지식베이스" description="추출한 요약과 노하우" />

      <div className="flex-1 space-y-4 p-6">
        <SearchFilterBar
          search={search}
          onSearchChange={setSearch}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          tags={tags}
          activeTagId={activeTagId}
          onTagChange={setActiveTagId}
        />

        {isLoading && (
          <div className={gridClass} aria-busy="true">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className={viewMode === "grid" ? "h-64" : "h-20"} />
            ))}
          </div>
        )}

        {/* 읽기 실패를 "요약이 없습니다" 로 렌더하지 않는다.
            둘을 같은 화면으로 보여주면 가장 나쁜 상태가 가장 평온해 보인다. */}
        {!isLoading && error && (
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-6">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-medium">목록을 불러오지 못했습니다</p>
                  <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    저장된 요약이 없다는 뜻이 아닙니다.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void refresh()}>
                  다시 시도
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!isLoading && !error && summaries.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-muted">
              <BookOpen className="size-7 text-muted-foreground" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-semibold">
              {hasFilter ? "조건에 맞는 요약이 없습니다" : "아직 저장된 요약이 없습니다"}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              {hasFilter
                ? activeTagName
                  ? `태그 "${activeTagName}" 로 좁힌 결과입니다. 다른 조건으로 찾아보세요.`
                  : "다른 표현으로 찾아보세요."
                : "YouTube 영상에서 지식을 추출하면 여기에 쌓입니다."}
            </p>
            {!hasFilter && (
              <Button asChild className="mt-4">
                <Link href="/extract">추출하러 가기</Link>
              </Button>
            )}
          </div>
        )}

        {!isLoading && !error && summaries.length > 0 && (
          <>
            <div className={gridClass}>
              {summaries.map((summary) => (
                <SummaryCard key={summary.id} summary={summary} viewMode={viewMode} />
              ))}
            </div>
            {(page > 0 || hasMore) && (
              <nav
                className="flex items-center justify-center gap-3 pt-2"
                aria-label="지식베이스 페이지 이동"
              >
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => goToPage(page - 1)}
                  disabled={page === 0}
                >
                  이전
                </Button>
                <span className="text-sm text-muted-foreground tabular-nums">{page + 1} 쪽</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => goToPage(page + 1)}
                  disabled={!hasMore}
                >
                  다음
                </Button>
              </nav>
            )}
          </>
        )}
      </div>
    </>
  )
}

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}

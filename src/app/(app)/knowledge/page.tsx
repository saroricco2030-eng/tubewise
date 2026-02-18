"use client"

import { useState, useEffect } from "react"
import { Header } from "@/components/layout/header"
import { SearchFilterBar } from "@/components/knowledge/search-filter-bar"
import { SummaryCard } from "@/components/knowledge/summary-card"
import { useKnowledge } from "@/hooks/use-knowledge"
import { Skeleton } from "@/components/ui/skeleton"
import { BookOpen } from "lucide-react"
import Link from "next/link"
import { Button } from "@/components/ui/button"

export default function KnowledgePage() {
  const [search, setSearch] = useState("")
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")

  const debouncedSearch = useDebounced(search, 300)
  const { summaries, isLoading } = useKnowledge({
    search: debouncedSearch,
    tags: [],
  })

  return (
    <>
      <Header title="Knowledge Base" description="Your extracted insights" />
      <div className="flex-1 space-y-4 p-6">
        <SearchFilterBar
          search={search}
          onSearchChange={setSearch}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
        />

        {isLoading && (
          <div className={viewMode === "grid" ? "grid gap-4 md:grid-cols-2 lg:grid-cols-3" : "space-y-3"}>
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className={viewMode === "grid" ? "h-64" : "h-20"} />
            ))}
          </div>
        )}

        {!isLoading && summaries.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-muted">
              <BookOpen className="size-7 text-muted-foreground" />
            </div>
            <h3 className="mt-4 text-lg font-semibold">No summaries yet</h3>
            <p className="mt-1 text-sm text-muted-foreground max-w-sm">
              Extract knowledge from YouTube videos to build your knowledge base
            </p>
            <Button asChild className="mt-4">
              <Link href="/extract">Start Extracting</Link>
            </Button>
          </div>
        )}

        {!isLoading && summaries.length > 0 && (
          <div
            className={
              viewMode === "grid"
                ? "grid gap-4 md:grid-cols-2 lg:grid-cols-3"
                : "space-y-3"
            }
          >
            {summaries.map((summary) => (
              <SummaryCard
                key={summary.id}
                summary={summary}
                viewMode={viewMode}
              />
            ))}
          </div>
        )}
      </div>
    </>
  )
}

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])

  return debounced
}

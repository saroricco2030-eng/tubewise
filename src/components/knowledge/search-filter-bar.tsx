"use client"

import { LayoutGrid, List, Search, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { KnowledgeTag } from "@/hooks/use-knowledge"

interface SearchFilterBarProps {
  search: string
  onSearchChange: (value: string) => void
  viewMode: "grid" | "list"
  onViewModeChange: (mode: "grid" | "list") => void
  tags: KnowledgeTag[]
  activeTagId: string | null
  onTagChange: (tagId: string | null) => void
}

/** 태그가 많으면 줄이 넘쳐 검색창을 밀어낸다. 상위 몇 개만 보여준다. */
const VISIBLE_TAG_LIMIT = 12

export function SearchFilterBar({
  search,
  onSearchChange,
  viewMode,
  onViewModeChange,
  tags,
  activeTagId,
  onTagChange,
}: SearchFilterBarProps) {
  const visibleTags = tags.slice(0, VISIBLE_TAG_LIMIT)
  const hiddenCount = tags.length - visibleTags.length
  const activeTag = tags.find((tag) => tag.id === activeTagId)

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="요약 검색"
            placeholder="요약 검색…"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex rounded-lg border" role="group" aria-label="보기 방식">
          <Button
            variant={viewMode === "grid" ? "secondary" : "ghost"}
            size="icon"
            className="size-9 rounded-r-none"
            onClick={() => onViewModeChange("grid")}
            aria-label="격자 보기"
            aria-pressed={viewMode === "grid"}
          >
            <LayoutGrid className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant={viewMode === "list" ? "secondary" : "ghost"}
            size="icon"
            className="size-9 rounded-l-none"
            onClick={() => onViewModeChange("list")}
            aria-label="목록 보기"
            aria-pressed={viewMode === "list"}
          >
            <List className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="태그 필터">
          {visibleTags.map((tag) => {
            const isActive = tag.id === activeTagId
            return (
              <Button
                key={tag.id}
                variant={isActive ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2.5 text-xs font-normal"
                onClick={() => onTagChange(isActive ? null : tag.id)}
                aria-pressed={isActive}
              >
                {tag.name}
                <span className="text-muted-foreground tabular-nums">{tag.summaryCount}</span>
              </Button>
            )
          })}

          {hiddenCount > 0 && !activeTag && (
            <Badge variant="outline" className="font-normal">
              +{hiddenCount}
            </Badge>
          )}

          {activeTag && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => onTagChange(null)}
            >
              <X className="size-3" aria-hidden="true" />
              필터 해제
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

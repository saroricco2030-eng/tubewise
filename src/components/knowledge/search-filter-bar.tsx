"use client"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { LayoutGrid, List, Search } from "lucide-react"

interface SearchFilterBarProps {
  search: string
  onSearchChange: (value: string) => void
  viewMode: "grid" | "list"
  onViewModeChange: (mode: "grid" | "list") => void
}

export function SearchFilterBar({
  search,
  onSearchChange,
  viewMode,
  onViewModeChange,
}: SearchFilterBarProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          placeholder="Search summaries..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-9"
        />
      </div>
      <div className="flex rounded-lg border">
        <Button
          variant={viewMode === "grid" ? "secondary" : "ghost"}
          size="icon"
          className="size-9 rounded-r-none"
          onClick={() => onViewModeChange("grid")}
        >
          <LayoutGrid className="size-4" />
        </Button>
        <Button
          variant={viewMode === "list" ? "secondary" : "ghost"}
          size="icon"
          className="size-9 rounded-l-none"
          onClick={() => onViewModeChange("list")}
        >
          <List className="size-4" />
        </Button>
      </div>
    </div>
  )
}

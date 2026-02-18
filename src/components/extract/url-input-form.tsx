"use client"

import { useState, useCallback } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Loader2, Link as LinkIcon, List, Tv } from "lucide-react"
import { parseYouTubeURL, parseBulkUrls } from "@/lib/youtube/parser"
import type { ParsedYouTubeURL } from "@/types/youtube"
import { BulkInputArea } from "./bulk-input-area"
import { VideoPreviewCard } from "./video-preview-card"

interface UrlInputFormProps {
  onSubmit: (parsed: ParsedYouTubeURL[]) => void
  isProcessing: boolean
}

const TYPE_LABELS: Record<string, { label: string; color: string }> = {
  video: { label: "Video", color: "bg-blue-500/10 text-blue-600" },
  channel: { label: "Channel", color: "bg-emerald-500/10 text-emerald-600" },
  playlist: { label: "Playlist", color: "bg-amber-500/10 text-amber-600" },
  unknown: { label: "Invalid", color: "bg-red-500/10 text-red-600" },
}

export function UrlInputForm({ onSubmit, isProcessing }: UrlInputFormProps) {
  const [singleUrl, setSingleUrl] = useState("")
  const [parsed, setParsed] = useState<ParsedYouTubeURL | null>(null)
  const [bulkParsed, setBulkParsed] = useState<ParsedYouTubeURL[]>([])
  const [activeTab, setActiveTab] = useState("single")

  const handleUrlChange = useCallback((value: string) => {
    setSingleUrl(value)
    if (value.trim()) {
      setParsed(parseYouTubeURL(value))
    } else {
      setParsed(null)
    }
  }, [])

  const handleBulkChange = useCallback((text: string) => {
    const results = parseBulkUrls(text)
    setBulkParsed(results)
  }, [])

  const handleSingleSubmit = () => {
    if (parsed && parsed.type !== "unknown") {
      onSubmit([parsed])
    }
  }

  const handleBulkSubmit = () => {
    const valid = bulkParsed.filter((p) => p.type !== "unknown")
    if (valid.length > 0) {
      onSubmit(valid)
    }
  }

  return (
    <div className="space-y-4">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="single" className="gap-2">
            <LinkIcon className="size-3.5" />
            Single URL
          </TabsTrigger>
          <TabsTrigger value="bulk" className="gap-2">
            <List className="size-3.5" />
            Bulk URLs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="single" className="space-y-4">
          <div className="relative">
            <Input
              placeholder="Paste YouTube URL (video, channel, or playlist)..."
              value={singleUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              className="h-12 pr-24 text-base"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSingleSubmit()
              }}
            />
            {parsed && parsed.type !== "unknown" && (
              <Badge
                variant="secondary"
                className={`absolute right-14 top-1/2 -translate-y-1/2 ${TYPE_LABELS[parsed.type].color}`}
              >
                {parsed.type === "channel" && <Tv className="mr-1 size-3" />}
                {TYPE_LABELS[parsed.type].label}
              </Badge>
            )}
            <Button
              size="sm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2"
              onClick={handleSingleSubmit}
              disabled={!parsed || parsed.type === "unknown" || isProcessing}
            >
              {isProcessing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                "Go"
              )}
            </Button>
          </div>

          {parsed && parsed.type !== "unknown" && (
            <VideoPreviewCard parsed={parsed} />
          )}

          {parsed?.type === "unknown" && singleUrl.trim() && (
            <p className="text-sm text-destructive">
              Invalid YouTube URL. Supported: video, channel (@handle), playlist
            </p>
          )}
        </TabsContent>

        <TabsContent value="bulk" className="space-y-4">
          <BulkInputArea
            onChange={handleBulkChange}
            parsedResults={bulkParsed}
          />
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {bulkParsed.filter((p) => p.type !== "unknown").length} valid /{" "}
              {bulkParsed.length} total
            </p>
            <Button
              onClick={handleBulkSubmit}
              disabled={
                bulkParsed.filter((p) => p.type !== "unknown").length === 0 ||
                isProcessing
              }
            >
              {isProcessing ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Process {bulkParsed.filter((p) => p.type !== "unknown").length}{" "}
              URLs
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

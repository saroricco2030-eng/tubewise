"use client"

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import type { ParsedYouTubeURL } from "@/types/youtube"

interface BulkInputAreaProps {
  onChange: (text: string) => void
  parsedResults: ParsedYouTubeURL[]
}

const TYPE_COLORS: Record<string, string> = {
  video: "bg-blue-500/10 text-blue-600",
  channel: "bg-emerald-500/10 text-emerald-600",
  playlist: "bg-amber-500/10 text-amber-600",
  unknown: "bg-red-500/10 text-red-600",
}

export function BulkInputArea({ onChange, parsedResults }: BulkInputAreaProps) {
  const [text, setText] = useState("")

  const handleChange = (value: string) => {
    setText(value)
    onChange(value)
  }

  return (
    <div className="space-y-3">
      <textarea
        placeholder="Paste multiple YouTube URLs (one per line)..."
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        className="min-h-[160px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-y"
        rows={6}
      />
      {parsedResults.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {parsedResults.map((p, i) => (
            <Badge
              key={i}
              variant="secondary"
              className={`text-xs ${TYPE_COLORS[p.type]}`}
            >
              {p.type === "unknown"
                ? `Invalid: ${p.originalUrl.slice(0, 30)}...`
                : `${p.type}: ${p.videoId || p.channelId || p.channelHandle || p.playlistId}`}
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}

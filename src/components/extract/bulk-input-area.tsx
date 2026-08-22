"use client"

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import type { ParsedYouTubeURL } from "@/types/youtube"

interface BulkInputAreaProps {
  onChange: (text: string) => void
  parsedResults: ParsedYouTubeURL[]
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
        aria-label="여러 YouTube URL"
        placeholder="YouTube URL 을 한 줄에 하나씩 붙여넣으세요"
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
              variant={p.type === "unknown" ? "outline" : "secondary"}
              className="font-normal text-xs"
            >
              {p.type === "unknown"
                ? `인식 불가: ${p.originalUrl.slice(0, 30)}…`
                : `${p.type}: ${p.videoId || p.channelId || p.channelHandle || p.playlistId}`}
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}

"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Film, Tv, ListVideo } from "lucide-react"
import type { ParsedYouTubeURL } from "@/types/youtube"

interface VideoPreviewCardProps {
  parsed: ParsedYouTubeURL
}

export function VideoPreviewCard({ parsed }: VideoPreviewCardProps) {
  const getIcon = () => {
    switch (parsed.type) {
      case "video":
        return <Film className="size-5 text-blue-500" />
      case "channel":
        return <Tv className="size-5 text-emerald-500" />
      case "playlist":
        return <ListVideo className="size-5 text-amber-500" />
      default:
        return null
    }
  }

  const getDescription = () => {
    switch (parsed.type) {
      case "video":
        return `Video ID: ${parsed.videoId}`
      case "channel":
        return parsed.channelHandle
          ? `Channel: @${parsed.channelHandle}`
          : `Channel ID: ${parsed.channelId}`
      case "playlist":
        return `Playlist ID: ${parsed.playlistId}`
      default:
        return "Unknown"
    }
  }

  const getInfo = () => {
    switch (parsed.type) {
      case "video":
        return "Transcript will be extracted from this video"
      case "channel":
        return "All videos from this channel will be fetched"
      case "playlist":
        return "All videos from this playlist will be fetched"
      default:
        return ""
    }
  }

  return (
    <Card className="border-dashed">
      <CardContent className="flex items-start gap-4 p-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
          {getIcon()}
        </div>
        <div className="flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium">{getDescription()}</p>
            <Badge variant="outline" className="text-[10px]">
              {parsed.type}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{getInfo()}</p>
          {parsed.playlistId && parsed.type === "video" && (
            <p className="text-xs text-muted-foreground">
              Also part of playlist: {parsed.playlistId}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

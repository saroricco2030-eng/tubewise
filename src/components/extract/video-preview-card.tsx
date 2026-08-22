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
        return <Film className="size-5 text-muted-foreground" aria-hidden="true" />
      case "channel":
        return <Tv className="size-5 text-muted-foreground" aria-hidden="true" />
      case "playlist":
        return <ListVideo className="size-5 text-muted-foreground" aria-hidden="true" />
      default:
        return null
    }
  }

  const getDescription = () => {
    switch (parsed.type) {
      case "video":
        return `영상 ID ${parsed.videoId}`
      case "channel":
        return parsed.channelHandle
          ? `채널 @${parsed.channelHandle}`
          : `채널 ID ${parsed.channelId}`
      case "playlist":
        return `재생목록 ID ${parsed.playlistId}`
      default:
        return "인식 불가"
    }
  }

  const getInfo = () => {
    switch (parsed.type) {
      case "video":
        return "이 영상의 자막에서 지식과 회상 문항을 만듭니다"
      case "channel":
        return "이 채널의 영상을 일괄 처리 큐에 넣습니다"
      case "playlist":
        return "이 재생목록의 영상을 일괄 처리 큐에 넣습니다"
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
              재생목록 {parsed.playlistId} 에도 포함된 영상입니다
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

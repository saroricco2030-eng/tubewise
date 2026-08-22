"use client"

import { memo } from "react"
import Link from "next/link"
import Image from "next/image"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import type { SummaryWithVideo } from "@/hooks/use-knowledge"

interface SummaryCardProps {
  summary: SummaryWithVideo
  viewMode: "grid" | "list"
}

export const SummaryCard = memo(function SummaryCard({ summary, viewMode }: SummaryCardProps) {
  const video = summary.videos
  // learning_cards(count) 는 [{ count: n }] 로 온다. 카드가 없으면 빈 배열이다.
  const cardCount = summary.learning_cards?.[0]?.count ?? 0

  if (viewMode === "list") {
    return (
      <Link href={`/knowledge/${summary.id}`}>
        <Card className="transition-colors hover:bg-accent/50 cursor-pointer">
          <CardContent className="flex items-start gap-4 p-4">
            {video?.thumbnail_url && (
              <Image
                src={video.thumbnail_url}
                alt={summary.title}
                width={64}
                height={64}
                className="size-16 rounded-md object-cover shrink-0"
              />
            )}
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-medium truncate">{summary.title}</h3>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                {summary.summary}
              </p>
              <div className="flex items-center gap-2 mt-2">
                {summary.suggested_tags?.slice(0, 3).map((tag, i) => (
                  <Badge key={i} variant="secondary" className="text-[10px]">
                    {tag}
                  </Badge>
                ))}
                <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                  {cardCount > 0 && `문항 ${cardCount} · `}
                  {new Date(summary.created_at).toLocaleDateString("ko-KR")}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </Link>
    )
  }

  return (
    <Link href={`/knowledge/${summary.id}`}>
      <Card className="transition-colors hover:bg-accent/50 cursor-pointer h-full">
        {video?.thumbnail_url && (
          <div className="relative overflow-hidden rounded-t-lg aspect-video">
            <Image
              src={video.thumbnail_url}
              alt={summary.title}
              fill
              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
              className="object-cover"
            />
          </div>
        )}
        <CardHeader className="pb-2">
          <h3 className="text-sm font-medium line-clamp-2">{summary.title}</h3>
          <p className="text-xs text-muted-foreground">
            {video?.title ?? "영상 정보 없음"}
          </p>
        </CardHeader>
        <CardContent className="pt-0 space-y-2">
          <p className="text-xs text-muted-foreground line-clamp-3">
            {summary.summary}
          </p>
          <div className="flex flex-wrap gap-1">
            {summary.suggested_tags?.slice(0, 3).map((tag, i) => (
              <Badge key={i} variant="secondary" className="text-[10px]">
                {tag}
              </Badge>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground tabular-nums">
            {cardCount > 0 && `문항 ${cardCount} · `}
            {new Date(summary.created_at).toLocaleDateString("ko-KR")}
          </p>
        </CardContent>
      </Card>
    </Link>
  )
})

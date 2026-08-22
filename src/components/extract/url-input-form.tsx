"use client"

import { useCallback, useEffect, useRef, useState } from "react"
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

// 격 예산: 이 화면의 액센트는 Primary CTA 한 곳뿐이다.
// 배지마다 색을 달리하면 액센트가 4곳이 되고, 타입 구분은 글자가 이미 하고 있다.
/** 입력이 멈춘 뒤 파싱까지의 지연. 지식베이스 검색(300ms)과 같은 감각으로 맞춘다. */
const BULK_PARSE_DEBOUNCE_MS = 250

const TYPE_LABELS: Record<string, { label: string }> = {
  video: { label: "영상" },
  channel: { label: "채널" },
  playlist: { label: "재생목록" },
  unknown: { label: "인식 불가" },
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

  // 키 입력마다 전체 텍스트를 재파싱하고 URL 수만큼 Badge 를 다시 그렸다.
  // 같은 파일군의 지식베이스 검색에는 debounce 가 있어, 여기 없는 것은 의도가 아니었다.
  //
  // 🔴 debounce 만 걸면 **마지막 입력을 잃는다** — 붙여넣고 250ms 안에 제출하면
  // 직전 파싱본이 등록된다(10개 붙여넣고 바로 누르면 조용히 9개나 0개만 들어간다).
  // 그래서 원문을 ref 에 보관하고, 제출 시 flush 한다.
  const bulkDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bulkTextRef = useRef("")

  const handleBulkChange = useCallback((text: string) => {
    bulkTextRef.current = text
    if (bulkDebounceRef.current) clearTimeout(bulkDebounceRef.current)
    bulkDebounceRef.current = setTimeout(
      () => setBulkParsed(parseBulkUrls(text)),
      BULK_PARSE_DEBOUNCE_MS
    )
  }, [])

  useEffect(
    () => () => {
      if (bulkDebounceRef.current) clearTimeout(bulkDebounceRef.current)
    },
    []
  )

  const handleSingleSubmit = () => {
    if (parsed && parsed.type !== "unknown") {
      onSubmit([parsed])
    }
  }

  const handleBulkSubmit = () => {
    // 대기 중인 debounce 를 버리고 **지금 입력된 원문**을 다시 판다.
    // 화면에 보이던 개수와 실제 등록 개수가 갈리면 사용자는 무엇이 빠졌는지 모른다.
    if (bulkDebounceRef.current) {
      clearTimeout(bulkDebounceRef.current)
      bulkDebounceRef.current = null
    }
    const parsed = parseBulkUrls(bulkTextRef.current)
    setBulkParsed(parsed)

    const valid = parsed.filter((entry) => entry.type !== "unknown")
    if (valid.length > 0) onSubmit(valid)
  }

  return (
    <div className="space-y-4">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="single" className="gap-2">
            <LinkIcon className="size-3.5" />
            URL 하나
          </TabsTrigger>
          <TabsTrigger value="bulk" className="gap-2">
            <List className="size-3.5" />
            여러 URL
          </TabsTrigger>
        </TabsList>

        <TabsContent value="single" className="space-y-4">
          <div className="relative">
            <Input
              aria-label="YouTube URL"
              placeholder="YouTube URL 붙여넣기 (영상 · 채널 · 재생목록)"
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
                className="absolute right-14 top-1/2 -translate-y-1/2 font-normal"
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
                "시작"
              )}
            </Button>
          </div>

          {parsed && parsed.type !== "unknown" && (
            <VideoPreviewCard parsed={parsed} />
          )}

          {parsed?.type === "unknown" && singleUrl.trim() && (
            <p className="text-sm text-destructive">
              인식할 수 없는 YouTube URL 입니다. 영상 · 채널(@handle) · 재생목록을 지원합니다.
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
              유효 {bulkParsed.filter((p) => p.type !== "unknown").length} / 전체{" "}
              {bulkParsed.length}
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
              {bulkParsed.filter((p) => p.type !== "unknown").length}개 일괄 등록
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

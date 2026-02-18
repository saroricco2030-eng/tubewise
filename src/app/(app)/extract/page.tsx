"use client"

import { useState } from "react"
import { Header } from "@/components/layout/header"
import { UrlInputForm } from "@/components/extract/url-input-form"
import { ManualModeDialog } from "@/components/extract/manual-mode-dialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Loader2, CheckCircle2, AlertCircle, Sparkles, ClipboardCopy } from "lucide-react"
import { toast } from "sonner"
import type { ParsedYouTubeURL } from "@/types/youtube"
import type { SummaryResult } from "@/types/ai"

type ProcessingStep = "idle" | "fetching" | "extracting" | "summarizing" | "done" | "error"

interface ProcessingState {
  step: ProcessingStep
  message: string
  videoTitle?: string
  transcript?: string
  summary?: SummaryResult
  error?: string
}

export default function ExtractPage() {
  const [state, setState] = useState<ProcessingState>({
    step: "idle",
    message: "",
  })
  const [manualOpen, setManualOpen] = useState(false)
  const [manualPrompt, setManualPrompt] = useState("")
  const [manualVideoTitle, setManualVideoTitle] = useState("")

  const processUrl = async (parsedUrls: ParsedYouTubeURL[]) => {
    const parsed = parsedUrls[0]
    if (!parsed) return

    // For channel/playlist, redirect to batch processing
    if (parsed.type === "channel" || parsed.type === "playlist") {
      toast.info("Channel/playlist batch processing - go to Jobs page after extraction starts")
    }

    try {
      // Step 1: Extract transcript
      if (parsed.type === "video" && parsed.videoId) {
        setState({ step: "extracting", message: "Extracting transcript..." })

        const transcriptRes = await fetch("/api/youtube/transcript", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videoId: parsed.videoId }),
        })

        if (!transcriptRes.ok) {
          const err = await transcriptRes.json()
          throw new Error(err.error || "Failed to extract transcript")
        }

        const transcriptData = await transcriptRes.json()
        const title = `Video ${parsed.videoId}`

        setState({
          step: "summarizing",
          message: `Transcript extracted (${transcriptData.wordCount} words). Summarizing...`,
          videoTitle: title,
          transcript: transcriptData.fullText,
        })

        // Step 2: Summarize
        const summarizeRes = await fetch("/api/summarize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: transcriptData.fullText,
            title,
            mode: "auto",
          }),
        })

        if (!summarizeRes.ok) {
          const err = await summarizeRes.json()

          // If Claude API not configured, offer manual mode
          if (err.error?.includes("API key")) {
            setManualPrompt(
              `Summarize this transcript:\n\n${transcriptData.fullText.slice(0, 2000)}`
            )
            setManualVideoTitle(title)
            setManualOpen(true)
            setState({
              step: "idle",
              message: "No API key - manual mode opened",
              transcript: transcriptData.fullText,
              videoTitle: title,
            })
            return
          }
          throw new Error(err.error || "Summarization failed")
        }

        const { result } = await summarizeRes.json()
        setState({
          step: "done",
          message: "Knowledge extracted successfully!",
          summary: result,
          videoTitle: title,
          transcript: transcriptData.fullText,
        })
        toast.success("Knowledge extracted!")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Processing failed"
      setState({ step: "error", message, error: message })
      toast.error(message)
    }
  }

  const handleManualSubmit = async (result: string) => {
    setManualOpen(false)
    try {
      const res = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: state.transcript,
          title: state.videoTitle,
          mode: "manual",
          manualResult: result,
        }),
      })
      if (!res.ok) throw new Error("Failed to save manual result")
      const data = await res.json()
      setState({
        step: "done",
        message: "Manual summary saved!",
        summary: data.result,
        videoTitle: state.videoTitle,
        transcript: state.transcript,
      })
      toast.success("Manual summary saved!")
    } catch {
      toast.error("Failed to save manual result")
    }
  }

  const handleCopyTranscript = async () => {
    if (state.transcript) {
      await navigator.clipboard.writeText(state.transcript)
      toast.success("Transcript copied to clipboard")
    }
  }

  const isProcessing = state.step === "extracting" || state.step === "summarizing" || state.step === "fetching"

  return (
    <>
      <Header title="Extract" description="Extract knowledge from YouTube" />
      <div className="flex-1 space-y-6 p-6">
        <UrlInputForm onSubmit={processUrl} isProcessing={isProcessing} />

        {/* Processing status */}
        {state.step !== "idle" && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                {isProcessing && <Loader2 className="size-4 animate-spin text-primary" />}
                {state.step === "done" && <CheckCircle2 className="size-4 text-emerald-500" />}
                {state.step === "error" && <AlertCircle className="size-4 text-destructive" />}
                <CardTitle className="text-sm">{state.message}</CardTitle>
              </div>
            </CardHeader>

            {state.step === "done" && state.summary && (
              <CardContent className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold">{state.summary.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{state.summary.summary}</p>
                </div>

                {state.summary.keyPoints && state.summary.keyPoints.length > 0 && (
                  <div>
                    <h4 className="text-sm font-medium mb-2">Key Points</h4>
                    <ul className="space-y-1">
                      {state.summary.keyPoints.map((point, i) => (
                        <li key={i} className="flex gap-2 text-sm">
                          <span className="text-primary shrink-0">-</span>
                          {point}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {state.summary.knowHow && state.summary.knowHow.length > 0 && (
                  <div>
                    <h4 className="text-sm font-medium mb-2">Know-How</h4>
                    <div className="space-y-2">
                      {state.summary.knowHow.map((item, i) => (
                        <div key={i} className="rounded-lg border p-3">
                          <p className="text-sm font-medium">{item.title}</p>
                          <p className="text-xs text-muted-foreground mt-1">{item.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {state.summary.suggestedTags && state.summary.suggestedTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {state.summary.suggestedTags.map((tag, i) => (
                      <Badge key={i} variant="secondary" className="text-xs">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            )}

            {state.transcript && (
              <CardContent className="pt-0">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCopyTranscript}
                    className="gap-1.5"
                  >
                    <ClipboardCopy className="size-3.5" />
                    Copy Transcript
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setManualPrompt(state.transcript || "")
                      setManualVideoTitle(state.videoTitle || "")
                      setManualOpen(true)
                    }}
                    className="gap-1.5"
                  >
                    <Sparkles className="size-3.5" />
                    Manual Summarize
                  </Button>
                </div>
              </CardContent>
            )}
          </Card>
        )}
      </div>

      <ManualModeDialog
        open={manualOpen}
        onOpenChange={setManualOpen}
        prompt={manualPrompt}
        videoTitle={manualVideoTitle}
        onSubmitResult={handleManualSubmit}
      />
    </>
  )
}

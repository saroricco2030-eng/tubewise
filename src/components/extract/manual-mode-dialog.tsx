"use client"

import { useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Check, Copy, ClipboardPaste } from "lucide-react"

interface ManualModeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  prompt: string
  videoTitle: string
  onSubmitResult: (result: string) => void
}

export function ManualModeDialog({
  open,
  onOpenChange,
  prompt,
  videoTitle,
  onSubmitResult,
}: ManualModeDialogProps) {
  const [copied, setCopied] = useState(false)
  const [pastedResult, setPastedResult] = useState("")
  const [step, setStep] = useState<1 | 2>(1)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleSubmit = () => {
    if (pastedResult.trim()) {
      onSubmitResult(pastedResult)
      setPastedResult("")
      setStep(1)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>수동 모드</DialogTitle>
          <DialogDescription>
            Anthropic 키가 없습니다. 아래 프롬프트를 복사해 원하는 AI 에 붙여넣고,
            받은 JSON 을 다시 여기에 붙여넣으세요. 자막 근거는 서버가 다시 대조합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Badge variant="outline">{videoTitle}</Badge>

          {step === 1 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                  1
                </span>
                <span className="text-sm font-medium">프롬프트 복사</span>
              </div>
              <div className="max-h-48 overflow-auto rounded-lg border bg-muted/50 p-3">
                <pre className="whitespace-pre-wrap text-xs text-muted-foreground">
                  {prompt.slice(0, 500)}
                  {prompt.length > 500 && "..."}
                </pre>
              </div>
              <div className="flex gap-2">
                <Button onClick={handleCopy} className="gap-2">
                  {copied ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  {copied ? "복사했습니다" : "전체 프롬프트 복사"}
                </Button>
                <Button variant="outline" onClick={() => setStep(2)}>
                  다음: 결과 붙여넣기
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                  2
                </span>
                <span className="text-sm font-medium">
                  AI 응답 붙여넣기
                </span>
              </div>
              <textarea
                value={pastedResult}
                onChange={(e) => setPastedResult(e.target.value)}
                aria-label="AI 응답 JSON"
                placeholder="AI 가 돌려준 JSON 을 붙여넣으세요"
                className="min-h-[200px] w-full rounded-lg border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
              />
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setStep(1)}>
                  이전
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={!pastedResult.trim()}
                  className="gap-2"
                >
                  <ClipboardPaste className="size-4" />
                  저장
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

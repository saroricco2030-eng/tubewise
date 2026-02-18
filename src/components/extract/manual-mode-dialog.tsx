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
          <DialogTitle>Manual Mode</DialogTitle>
          <DialogDescription>
            No API key configured. Copy the prompt below, paste it into Claude
            or any AI, then paste the result back.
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
                <span className="text-sm font-medium">Copy prompt</span>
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
                  {copied ? "Copied!" : "Copy Full Prompt"}
                </Button>
                <Button variant="outline" onClick={() => setStep(2)}>
                  Next: Paste Result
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
                  Paste AI response here
                </span>
              </div>
              <textarea
                value={pastedResult}
                onChange={(e) => setPastedResult(e.target.value)}
                placeholder="Paste the JSON response from Claude here..."
                className="min-h-[200px] w-full rounded-lg border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
              />
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={!pastedResult.trim()}
                  className="gap-2"
                >
                  <ClipboardPaste className="size-4" />
                  Save Result
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

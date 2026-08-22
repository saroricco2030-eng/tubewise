"use client"

import { useId } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

/**
 * 되돌릴 수 없는 동작의 확인 대화상자.
 *
 * 🔴 `window.confirm` 을 쓰지 않는 이유는 취향이 아니다:
 * 같은 탭에서 대화상자가 반복되면 브라우저가 "이 페이지가 추가 대화상자를 만들지 못하게
 * 하기" 를 제안하고, 사용자가 체크하면 그 뒤 `confirm()` 은 **묻지 않고 즉시 false 를
 * 반환한다.** 화면에는 아무 일도 일어나지 않고 삭제 버튼이 조용히 죽는다 —
 * 실패가 "아무 일 없음" 으로 보이는, 이 저장소가 반복해서 잡아온 바로 그 형태다.
 *
 * 부수적으로 문구에 서식을 줄 수 있어 "무엇이 함께 사라지는가" 를 목록으로 보여줄 수 있다.
 */
export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** 무엇이 사라지는지. 문장 하나가 아니라 세어 보여주는 목록이어야 한다. */
  description: React.ReactNode
  confirmLabel: string
  cancelLabel?: string
  isBusy?: boolean
  onConfirm: () => void
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "취소",
  isBusy = false,
  onConfirm,
}: ConfirmDialogProps) {
  const descriptionId = useId()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        aria-describedby={descriptionId}
        // 파괴적 동작에서 기본 포커스가 확인 버튼에 가면 Enter 한 번에 삭제된다.
        // 취소가 먼저 잡히도록 자동 포커스를 막고 아래에서 취소에 명시한다.
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription id={descriptionId} asChild>
            <div className="space-y-2 text-sm">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            autoFocus
            disabled={isBusy}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button type="button" variant="destructive" disabled={isBusy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

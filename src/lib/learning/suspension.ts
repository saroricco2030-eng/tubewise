/**
 * 보류 사유 문구의 단일 출처.
 *
 * 예전에는 지식 상세가 사유와 무관하게 "근거 미확인" 이라고 적었다 — 반복 실패로 보류된
 * 문항까지 인용문이 잘못됐다고 말한 셈이라, 사용자는 멀쩡한 자막을 의심하게 된다.
 */
import type { SuspendReason } from "@/types/database"

export interface SuspendCopy {
  label: string
  what: string
}

export const SUSPEND_COPY: Record<SuspendReason, SuspendCopy> = {
  evidence_unverified: {
    label: "근거 미확인",
    what: "인용문을 자막에서 찾지 못했습니다. 문항이 틀렸을 가능성이 있으니 원문을 확인하고 되살리세요.",
  },
  leech: {
    label: "반복 실패",
    what: "여러 번 틀려서 자동 보류됐습니다. 문항 자체가 모호하거나 두 가지를 묻고 있을 수 있습니다.",
  },
  manual: { label: "직접 보류", what: "사용자가 직접 큐에서 뺐습니다." },
}

/** 사유가 NULL 이거나 우리가 모르는 값일 수 있다. 그때 "근거 미확인" 이라고 우기지 않는다. */
export function describeSuspendReason(reason: string | null): SuspendCopy {
  if (reason && reason in SUSPEND_COPY) return SUSPEND_COPY[reason as SuspendReason]
  return {
    label: "보류됨",
    what: "보류 사유가 기록되지 않았습니다. 원문을 확인하고 되살리거나 지울 수 있습니다.",
  }
}

"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, Check, Download, Loader2, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Header } from "@/components/layout/header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
// 타입은 defaults.ts 가 소유한다. 화면이 사본을 들고 있으면 서버 스키마와 조용히 갈린다.
import type { LearningSettings } from "@/lib/learning/defaults"

/**
 * 설정 — API 키 · 학습 · 데이터 · 계정.
 *
 * 이전 화면과 달라진 것:
 *  · 저장된 키를 **다시 내려받지 않는다.** 예전에는 profiles 에서 평문 키를 그대로 읽어
 *    input 에 채웠다 — 네트워크 탭·브라우저 메모리·XSS 어느 쪽으로든 새는 값이었다.
 *  · YouTube 키가 실제로 쓰인다. 예전에는 저장은 되는데 코드가 서버 환경변수만 읽었다.
 *  · 데이터 내보내기와 계정 삭제가 생겼다. 이동권·삭제권이 코드에 아예 없었다.
 */

type Provider = "anthropic" | "youtube"

interface SecretStatus {
  provider: Provider
  isSet: boolean
  hint: string | null
  setAt: string | null
}

interface Bound {
  min: number
  max: number
}

interface LearningBounds {
  dailyNewCardLimit: Bound
  leechLapseThreshold: Bound
}

/**
 * 서버가 bounds 를 보내는데 화면이 안 읽고 리터럴을 다시 적으면, defaults.ts 가
 * 없애려던 "세 번째 사본" 이 그대로 부활한다. 서버 값을 쓰되 도착 전 표시용 기본만 둔다.
 */
const FALLBACK_BOUNDS: LearningBounds = {
  dailyNewCardLimit: { min: 0, max: 200 },
  leechLapseThreshold: { min: 2, max: 50 },
}

interface InventoryEntry {
  label: string
  count: number | null
  error: string | null
}

const PROVIDER_META: Record<
  Provider,
  {
    title: string
    description: string
    placeholder: string
    consoleUrl: string
    consoleLabel: string
    absentNote: string
  }
> = {
  anthropic: {
    title: "Anthropic API 키",
    description: "지식 추출과 회상 문항 생성에 사용됩니다.",
    placeholder: "sk-ant-…",
    consoleUrl: "https://console.anthropic.com/",
    consoleLabel: "console.anthropic.com",
    absentNote: "미설정 — 서버 기본 키가 있으면 그것을 쓰고, 없으면 수동 모드로 진행합니다.",
  },
  youtube: {
    title: "YouTube Data API 키",
    description: "채널·재생목록 일괄 처리와 영상 제목·썸네일 조회에 사용됩니다.",
    placeholder: "AIza…",
    consoleUrl: "https://console.cloud.google.com/apis/credentials",
    consoleLabel: "Google Cloud Console",
    absentNote: "미설정 — 단일 영상 자막 추출은 키 없이도 동작합니다.",
  },
}

/** 서버 응답이 도착하기 전에 보여줄 값. 실제 검증 기준은 서버가 보낸 값이다. */
const FALLBACK_CONFIRMATION = "계정을 삭제합니다"

export default function SettingsPage() {
  const router = useRouter()

  const [statuses, setStatuses] = useState<SecretStatus[] | null>(null)
  const [keyLoadError, setKeyLoadError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<Provider, string>>({ anthropic: "", youtube: "" })
  const [busyProvider, setBusyProvider] = useState<Provider | null>(null)

  const [learning, setLearning] = useState<LearningSettings | null>(null)
  const [bounds, setBounds] = useState<LearningBounds>(FALLBACK_BOUNDS)
  const [confirmationPhrase, setConfirmationPhrase] = useState(FALLBACK_CONFIRMATION)
  const [learningDraft, setLearningDraft] = useState<LearningSettings | null>(null)
  const [isSavingLearning, setIsSavingLearning] = useState(false)

  const [inventory, setInventory] = useState<InventoryEntry[] | null>(null)
  const [inventoryError, setInventoryError] = useState<string | null>(null)
  const [learningError, setLearningError] = useState<string | null>(null)
  const [deleteConfirmation, setDeleteConfirmation] = useState("")
  const [isDeleting, setIsDeleting] = useState(false)
  const [isExporting, setIsExporting] = useState(false)

  const loadAll = useCallback(async () => {
    const [keysRes, learningRes, accountRes] = await Promise.allSettled([
      fetch("/api/settings/keys"),
      fetch("/api/settings/learning"),
      fetch("/api/account"),
    ])

    if (keysRes.status === "fulfilled" && keysRes.value.ok) {
      const data = await keysRes.value.json()
      setStatuses(data.secrets ?? [])
      setKeyLoadError(null)
    } else {
      // 읽기 실패를 "키 없음" 으로 보여주지 않는다. 그 화면을 보고 키를 다시 넣으면
      // 멀쩡한 키를 덮어쓰게 된다.
      setKeyLoadError("키 상태를 확인하지 못했습니다. 키가 없다는 뜻이 아닙니다.")
    }

    if (learningRes.status === "fulfilled" && learningRes.value.ok) {
      const data = await learningRes.value.json()
      setLearning(data.settings)
      setLearningDraft(data.settings)
      if (data.bounds) setBounds(data.bounds)
      setLearningError(null)
    } else {
      // 읽기 실패를 "불러오는 중" 으로 렌더하면 영원히 로딩 상태로 보인다.
      setLearningError("학습 설정을 불러오지 못했습니다.")
    }

    if (accountRes.status === "fulfilled" && accountRes.value.ok) {
      const data = await accountRes.value.json()
      setInventory(data.inventory?.entries ?? [])
      // 확인 문구는 서버가 소유한다. 화면이 사본을 들고 있으면 서버에서 바꿨을 때
      // 안내와 검증이 조용히 갈리고 삭제가 영원히 400 이 된다.
      if (typeof data.confirmationPhrase === "string") {
        setConfirmationPhrase(data.confirmationPhrase)
      }
      setInventoryError(null)
    } else {
      // 🔴 이 else 가 없어서, 조회가 실패하면 inventory 가 null 로 남고
      // hasUncountable 이 false 가 되어 **삭제 가드가 열렸다.**
      // 무엇이 사라지는지 하나도 못 보여주는 채로 삭제 버튼이 활성화됐다.
      setInventoryError("삭제 대상을 확인하지 못했습니다.")
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function submitKey(provider: Provider, action: "set" | "clear") {
    setBusyProvider(provider)
    try {
      const res = await fetch("/api/settings/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, action, value: drafts[provider] }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `저장하지 못했습니다 (${res.status})`)

      setDrafts((current) => ({ ...current, [provider]: "" }))
      setStatuses((current) => (current ?? []).map((s) => (s.provider === provider ? body.secret : s)))
      toast.success(action === "set" ? "키를 저장했습니다" : "키를 삭제했습니다")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "저장하지 못했습니다")
    } finally {
      setBusyProvider(null)
    }
  }

  async function saveLearning() {
    if (!learningDraft) return
    setIsSavingLearning(true)
    try {
      const res = await fetch("/api/settings/learning", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(learningDraft),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "저장하지 못했습니다")
      setLearning(body.settings)
      setLearningDraft(body.settings)
      toast.success("학습 설정을 저장했습니다")
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "저장하지 못했습니다")
    } finally {
      setIsSavingLearning(false)
    }
  }

  async function exportData(includeTranscripts: boolean) {
    setIsExporting(true)
    try {
      const res = await fetch(`/api/account/export?includeTranscripts=${includeTranscripts}`)
      if (!res.ok && res.status !== 207) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? "내보내지 못했습니다")
      }
      const payload = await res.json()
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `tubewise-export-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)

      // 부분 내보내기를 성공으로 말하지 않는다.
      if (payload.complete === false) {
        toast.warning(`일부 항목이 빠졌습니다: ${(payload.omissions ?? []).slice(0, 2).join(" / ")}`)
      } else {
        toast.success("내보내기 파일을 저장했습니다")
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "내보내지 못했습니다")
    } finally {
      setIsExporting(false)
    }
  }

  async function deleteAccount() {
    setIsDeleting(true)
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmation }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? "삭제하지 못했습니다")

      if (body.verified === false) {
        toast.warning(
          `삭제했지만 일부가 남아 있습니다: ${(body.leftovers ?? [])
            .map((l: { label: string; count: number }) => `${l.label} ${l.count}`)
            .join(" · ")}`
        )
      } else {
        toast.success("계정과 모든 데이터를 삭제했습니다")
      }

      // signOut() 한 줄 때문에 supabase-js 전체를 이 라우트 번들에 실을 이유가 없다.
      await fetch("/api/auth/signout", { method: "POST" })
      router.push("/login")
      router.refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "삭제하지 못했습니다")
    } finally {
      setIsDeleting(false)
    }
  }

  const totalItems = (inventory ?? []).reduce((sum, entry) => sum + (entry.count ?? 0), 0)
  // 목록 자체를 못 받은 경우도 "셀 수 없음" 이다. null 을 빈 배열로 바꿔 세면
  // "세어 봤더니 문제 없음" 과 "아예 못 셌음" 이 같은 결론이 된다.
  const hasUncountable =
    inventory === null || inventoryError !== null || inventory.some((entry) => entry.count === null)

  return (
    <>
      <Header title="설정" description="API 키 · 학습 · 데이터" />

      <div className="w-full max-w-2xl flex-1 space-y-6 p-6">
        {/* ─── API 키 ─── */}
        {keyLoadError && (
          <Card className="border-destructive/40">
            <CardContent className="flex items-start gap-3 p-4">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium">키 상태를 확인하지 못했습니다</p>
                <p className="mt-1 text-sm text-muted-foreground">{keyLoadError}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  확인되기 전에 덮어쓰지 마세요.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {(Object.keys(PROVIDER_META) as Provider[]).map((provider) => {
          const meta = PROVIDER_META[provider]
          const status = statuses?.find((s) => s.provider === provider)
          const isBusy = busyProvider === provider

          return (
            <Card key={provider}>
              <CardHeader>
                <CardTitle className="text-base">{meta.title}</CardTitle>
                <CardDescription>
                  {meta.description}{" "}
                  <a
                    href={meta.consoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    {meta.consoleLabel}
                  </a>
                  에서 발급합니다.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3">
                {status?.isSet ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Check className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-xs">{status.hint}</span>
                    {status.setAt && (
                      <span className="text-xs text-muted-foreground">
                        {new Date(status.setAt).toLocaleDateString("ko-KR")} 저장
                      </span>
                    )}
                  </div>
                ) : (
                  statuses && (
                    <Badge variant="outline" className="font-normal">
                      {meta.absentNote}
                    </Badge>
                  )
                )}

                <div className="flex gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={meta.title}
                    placeholder={status?.isSet ? "새 키로 교체하려면 입력" : meta.placeholder}
                    value={drafts[provider]}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [provider]: event.target.value }))
                    }
                  />
                  <Button
                    onClick={() => void submitKey(provider, "set")}
                    disabled={isBusy || drafts[provider].trim().length === 0}
                    className="shrink-0 gap-2"
                  >
                    {isBusy ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="size-4" aria-hidden="true" />
                    )}
                    저장
                  </Button>
                  {status?.isSet && (
                    <Button
                      variant="outline"
                      onClick={() => void submitKey(provider, "clear")}
                      disabled={isBusy}
                      aria-label={`${meta.title} 삭제`}
                      className="shrink-0"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>

                <p className="text-xs text-muted-foreground">
                  저장된 키는 암호화되어 서버에만 보관되며, 이 화면으로 다시 내려오지 않습니다.
                </p>
              </CardContent>
            </Card>
          )
        })}

        {/* ─── 학습 설정 ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">학습 설정</CardTitle>
            <CardDescription>
              두 값 모두 표준이 아니라 제품 기본값입니다. 자기 속도에 맞게 바꾸세요.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {learningError && (
              <p className="text-sm text-destructive" role="alert">
                {learningError} 설정값이 없다는 뜻이 아닙니다.
              </p>
            )}
            {learningDraft ? (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="daily-new" className="text-sm font-medium">
                    하루 신규 문항 상한
                  </label>
                  <Input
                    id="daily-new"
                    type="number"
                    min={bounds.dailyNewCardLimit.min}
                    max={bounds.dailyNewCardLimit.max}
                    // 설명문을 입력에 묶지 않으면 스크린리더는 라벨만 읽고 넘어간다.
                    // 범위를 벗어난 값도 시각적으로만 틀려 보이면 비시각 사용자에게는 보이지 않는다.
                    aria-describedby="daily-new-help"
                    aria-invalid={
                      learningDraft.dailyNewCardLimit < bounds.dailyNewCardLimit.min ||
                      learningDraft.dailyNewCardLimit > bounds.dailyNewCardLimit.max
                    }
                    value={learningDraft.dailyNewCardLimit}
                    onChange={(event) =>
                      setLearningDraft((current) =>
                        current
                          ? { ...current, dailyNewCardLimit: Number(event.target.value) }
                          : current
                      )
                    }
                    className="max-w-32 tabular-nums"
                  />
                  <p id="daily-new-help" className="text-xs text-muted-foreground">
                    {bounds.dailyNewCardLimit.min}~{bounds.dailyNewCardLimit.max} 사이. 이 상한이
                    없으면 채널 하나를 추출한 날 수천 장이 한꺼번에 만기가 되어 큐를 쓸 수 없게
                    됩니다. 0 으로 두면 신규를 완전히 멈춥니다.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="leech" className="text-sm font-medium">
                    자동 보류 실패 횟수
                  </label>
                  <Input
                    id="leech"
                    type="number"
                    min={bounds.leechLapseThreshold.min}
                    max={bounds.leechLapseThreshold.max}
                    aria-describedby="leech-help"
                    aria-invalid={
                      learningDraft.leechLapseThreshold < bounds.leechLapseThreshold.min ||
                      learningDraft.leechLapseThreshold > bounds.leechLapseThreshold.max
                    }
                    value={learningDraft.leechLapseThreshold}
                    onChange={(event) =>
                      setLearningDraft((current) =>
                        current
                          ? { ...current, leechLapseThreshold: Number(event.target.value) }
                          : current
                      )
                    }
                    className="max-w-32 tabular-nums"
                  />
                  <p id="leech-help" className="text-xs text-muted-foreground">
                    {bounds.leechLapseThreshold.min}~{bounds.leechLapseThreshold.max} 사이. 이 횟수
                    이상 틀린 문항은 큐에서 빠집니다. 반복해서 틀리는 문항은 대개 기억이
                    아니라 문항이 문제입니다. 보류 카드는 복습 화면에서 되살릴 수 있습니다.
                  </p>
                </div>

                <Button
                  onClick={() => void saveLearning()}
                  disabled={
                    isSavingLearning ||
                    (learning !== null &&
                      learning.dailyNewCardLimit === learningDraft.dailyNewCardLimit &&
                      learning.leechLapseThreshold === learningDraft.leechLapseThreshold)
                  }
                  className="gap-2"
                >
                  {isSavingLearning ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="size-4" aria-hidden="true" />
                  )}
                  학습 설정 저장
                </Button>
              </>
            ) : (
              !learningError && <p className="text-sm text-muted-foreground">불러오는 중…</p>
            )}
          </CardContent>
        </Card>

        {/* ─── 데이터 ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">내 데이터</CardTitle>
            <CardDescription>
              지금까지 쌓인 것과, 언제든 꺼낼 수 있는 방법.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inventory && (
              <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                {inventory.map((entry) => (
                  <li key={entry.label} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">{entry.label}</span>
                    <span className="tabular-nums">
                      {entry.count === null ? "확인 실패" : entry.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => void exportData(false)}
                disabled={isExporting}
                className="gap-2"
              >
                {isExporting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-4" aria-hidden="true" />
                )}
                JSON 내보내기
              </Button>
              <Button
                variant="ghost"
                onClick={() => void exportData(true)}
                disabled={isExporting}
                className="gap-2"
              >
                자막까지 포함해 내보내기
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              API 키는 내보내지 않습니다 — 암호화해 보관하는 값을 평문 파일로 내보내면 암호화가
              무의미해집니다.
            </p>
          </CardContent>
        </Card>

        {/* ─── 위험 구역 ─── */}
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-base">계정 삭제</CardTitle>
            <CardDescription>
              계정과 아래 데이터가 영구히 사라집니다. 되돌릴 수 없습니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inventory && (
              <p className="text-sm text-muted-foreground">
                삭제 대상:{" "}
                {inventory
                  .filter((entry) => (entry.count ?? 0) > 0)
                  .map((entry) => `${entry.label} ${entry.count}`)
                  .join(" · ") || "저장된 데이터 없음"}
                {totalItems > 0 && ` (합계 ${totalItems}건)`}
              </p>
            )}

            {hasUncountable && (
              <p className="text-sm text-destructive" role="alert">
                {inventoryError ?? "일부 항목을 세지 못했습니다."} 무엇이 사라지는지 확인되기
                전에는 삭제를 진행하지 않습니다.
              </p>
            )}

            <div className="space-y-1.5">
              <label htmlFor="delete-confirm" className="text-sm font-medium">
                확인을 위해 <span className="font-mono">{confirmationPhrase}</span> 를 입력하세요
              </label>
              <Input
                id="delete-confirm"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
                placeholder={confirmationPhrase}
              />
            </div>

            <Button
              variant="outline"
              onClick={() => void deleteAccount()}
              disabled={isDeleting || hasUncountable || deleteConfirmation !== confirmationPhrase}
              className="gap-2 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              {isDeleting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="size-4" aria-hidden="true" />
              )}
              계정과 모든 데이터 삭제
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

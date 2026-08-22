"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Sparkles, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"

/**
 * 이 오류를 그대로 보여주면 **그 이메일로 가입된 계정이 있는지**가 새는가.
 * 새는 것만 성공 문구로 덮는다. 나머지는 사용자가 고칠 수 있으므로 알려준다.
 */
function isEnumerationRevealingError(error: { message?: string; code?: string }): boolean {
  const haystack = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase()
  return (
    haystack.includes("already registered") ||
    haystack.includes("already been registered") ||
    haystack.includes("user_already_exists") ||
    haystack.includes("email_exists")
  )
}

/** 사용자가 실제로 고칠 수 있는 말로 바꾼다. 원문을 그대로 흘리지 않는다. */
function describeSignupError(error: { message?: string; status?: number }): string {
  const message = (error.message ?? "").toLowerCase()
  if (error.status === 429 || message.includes("rate limit") || message.includes("too many")) {
    return "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요."
  }
  if (message.includes("password")) {
    return "비밀번호가 조건을 만족하지 않습니다. 6자 이상으로 다시 시도해 주세요."
  }
  if (message.includes("email") && message.includes("invalid")) {
    return "이메일 형식이 올바르지 않습니다."
  }
  return "가입에 실패했습니다. 입력을 확인하고 다시 시도해 주세요."
}

export default function SignupPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/api/auth/callback`,
        },
      })
      if (error) {
        // 🔴 두 종류의 실패를 갈라야 한다.
        //
        //  ① **계정 열거를 흘리는 오류** — "User already registered" 류.
        //     이건 성공과 같은 문구로 답해야 한다. 다르게 답하면 그 이메일의 가입 여부가 샌다.
        //  ② **사용자가 고칠 수 있는 오류** — 약한 비밀번호, 잘못된 이메일 형식, 레이트리밋.
        //     이건 그대로 알려줘야 한다. 삼키면 사용자는 왜 로그인이 안 되는지 영원히 모른다.
        //
        // 라운드 1 에서 ①을 막으려다 ②까지 성공으로 덮었다 — 실패한 쓰기를 성공으로 렌더하는
        // 형태가 됐고, 그건 이 저장소가 반복해서 잡아온 바로 그 결함이다.
        if (isEnumerationRevealingError(error)) {
          toast.success("가입 요청을 접수했습니다. 메일함에서 확인 링크를 확인해 주세요.")
          router.push("/login")
          return
        }
        toast.error(describeSignupError(error))
        return
      }
      toast.success("가입 요청을 접수했습니다. 메일함에서 확인 링크를 확인해 주세요.")
      router.push("/login")
    } catch {
      toast.error("가입에 실패했습니다. 잠시 후 다시 시도해 주세요.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 mb-2">
            <Sparkles className="size-6 text-primary" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold leading-none">계정 만들기</h1>
          <CardDescription>YouTube 강의에서 지식을 뽑아 복습까지 이어갑니다</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSignup} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="email">
                이메일
              </label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="password">
                비밀번호
              </label>
              <Input
                id="password"
                type="password"
                placeholder="6자 이상"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>
            <Button type="submit" className="w-full gap-2" disabled={loading}>
              {loading && <Loader2 className="size-4 animate-spin" />}
              가입하기
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            이미 계정이 있으신가요?{" "}
            <Link href="/login" className="text-primary underline">
              로그인
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

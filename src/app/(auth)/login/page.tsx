"use client"

import { Suspense, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Sparkles, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}

function LoginForm() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()
  // 열린 리다이렉트 방지: `//evil.com` · `https://evil.com` 같은 값이 넘어오면 무시한다.
  const requestedRedirect = searchParams.get("redirect") ?? ""
  const redirect =
    requestedRedirect.startsWith("/") && !requestedRedirect.startsWith("//")
      ? requestedRedirect
      : "/"

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        // 🔴 Supabase 오류 문구를 그대로 보여주지 않는다.
        // "Invalid login credentials" 와 "Email not confirmed" 는 서로 다른 문구이고,
        // 후자는 **그 이메일로 가입된 계정이 있다**는 사실을 알려준다(계정 열거).
        // 로그인 실패는 이유와 무관하게 한 가지 문구로만 답한다.
        // 로그를 남길 곳이 생기면 원인은 서버 쪽에만 기록한다.
        toast.error("이메일 또는 비밀번호가 올바르지 않습니다.")
        return
      }
      router.push(redirect)
      router.refresh()
    } catch {
      toast.error("로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.")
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
          <h1 className="text-lg font-semibold leading-none">다시 오셨군요</h1>
          <CardDescription>계정으로 로그인합니다</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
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
                placeholder="비밀번호"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full gap-2" disabled={loading}>
              {loading && <Loader2 className="size-4 animate-spin" />}
              로그인
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            계정이 없으신가요?{" "}
            <Link href="/signup" className="text-primary underline">
              가입하기
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

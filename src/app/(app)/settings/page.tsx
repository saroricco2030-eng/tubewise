"use client"

import { useState, useEffect } from "react"
import { Header } from "@/components/layout/header"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Eye, EyeOff, Save, Loader2, CheckCircle2 } from "lucide-react"
import { toast } from "sonner"
import { createClient } from "@/lib/supabase/client"

interface ApiKeys {
  claude_api_key: string
  youtube_api_key: string
}

export default function SettingsPage() {
  const [keys, setKeys] = useState<ApiKeys>({ claude_api_key: "", youtube_api_key: "" })
  const [showClaude, setShowClaude] = useState(false)
  const [showYoutube, setShowYoutube] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    async function loadKeys() {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data } = await supabase
        .from("profiles")
        .select("claude_api_key, youtube_api_key")
        .eq("id", user.id)
        .single()

      if (data) {
        setKeys({
          claude_api_key: (data as { claude_api_key: string | null }).claude_api_key ?? "",
          youtube_api_key: (data as { youtube_api_key: string | null }).youtube_api_key ?? "",
        })
      }
      setLoaded(true)
    }
    loadKeys()
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("Not authenticated")

      const { error } = await supabase
        .from("profiles")
        .update({
          claude_api_key: keys.claude_api_key || null,
          youtube_api_key: keys.youtube_api_key || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id)

      if (error) throw new Error(error.message)
      toast.success("API keys saved successfully")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  const maskKey = (key: string) => {
    if (!key) return ""
    if (key.length <= 8) return "****"
    return key.slice(0, 7) + "..." + key.slice(-4)
  }

  return (
    <>
      <Header title="Settings" description="Manage API keys and preferences" />
      <div className="flex-1 space-y-6 p-6 max-w-2xl">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Claude API Key</CardTitle>
            <CardDescription>
              Required for AI-powered summarization. Get your key from{" "}
              <a
                href="https://console.anthropic.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                console.anthropic.com
              </a>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative">
              <Input
                type={showClaude ? "text" : "password"}
                placeholder="sk-ant-..."
                value={keys.claude_api_key}
                onChange={(e) => setKeys({ ...keys, claude_api_key: e.target.value })}
                className="pr-10"
              />
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-1 top-1/2 -translate-y-1/2 size-7"
                onClick={() => setShowClaude(!showClaude)}
              >
                {showClaude ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </Button>
            </div>
            {keys.claude_api_key && (
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span className="text-xs text-muted-foreground">
                  Key set: {maskKey(keys.claude_api_key)}
                </span>
              </div>
            )}
            {!keys.claude_api_key && loaded && (
              <Badge variant="outline" className="text-amber-600 bg-amber-500/10">
                Not configured - manual mode available
              </Badge>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">YouTube Data API Key</CardTitle>
            <CardDescription>
              Required for channel/playlist batch processing. Get your key from{" "}
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                Google Cloud Console
              </a>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative">
              <Input
                type={showYoutube ? "text" : "password"}
                placeholder="AIza..."
                value={keys.youtube_api_key}
                onChange={(e) => setKeys({ ...keys, youtube_api_key: e.target.value })}
                className="pr-10"
              />
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-1 top-1/2 -translate-y-1/2 size-7"
                onClick={() => setShowYoutube(!showYoutube)}
              >
                {showYoutube ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </Button>
            </div>
            {keys.youtube_api_key && (
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span className="text-xs text-muted-foreground">
                  Key set: {maskKey(keys.youtube_api_key)}
                </span>
              </div>
            )}
            {!keys.youtube_api_key && loaded && (
              <Badge variant="outline" className="text-amber-600 bg-amber-500/10">
                Not configured - single video transcripts still work
              </Badge>
            )}
          </CardContent>
        </Card>

        <Button onClick={handleSave} disabled={saving} className="gap-2">
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save Settings
        </Button>
      </div>
    </>
  )
}

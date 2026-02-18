import { Header } from "@/components/layout/header"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { BookOpen, Download, ListVideo, Sparkles } from "lucide-react"
import Link from "next/link"

const quickActions = [
  {
    title: "Extract",
    description: "Paste a YouTube URL and extract transcripts instantly",
    href: "/extract",
    icon: Download,
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  {
    title: "Knowledge Base",
    description: "Browse your summarized insights and know-how",
    href: "/knowledge",
    icon: BookOpen,
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  {
    title: "Batch Jobs",
    description: "Process entire channels or playlists at once",
    href: "/jobs",
    icon: ListVideo,
    color: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
]

export default function DashboardPage() {
  return (
    <>
      <Header title="Dashboard" description="YouTube Knowledge Extractor" />
      <div className="flex-1 space-y-6 p-6">
        <div className="flex items-center gap-3">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10">
            <Sparkles className="size-6 text-primary" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              Welcome to TubeWise
            </h2>
            <p className="text-muted-foreground">
              Extract knowledge from YouTube lectures automatically
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {quickActions.map((action) => (
            <Link key={action.href} href={action.href}>
              <Card className="transition-colors hover:bg-accent/50 cursor-pointer h-full">
                <CardHeader className="pb-3">
                  <div className={`w-fit rounded-lg p-2 ${action.color}`}>
                    <action.icon className="size-5" />
                  </div>
                  <CardTitle className="text-base">{action.title}</CardTitle>
                  <CardDescription>{action.description}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Getting Started</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <div className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                1
              </span>
              <p>Go to <strong className="text-foreground">Settings</strong> and add your YouTube Data API key and Claude API key</p>
            </div>
            <div className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                2
              </span>
              <p>Navigate to <strong className="text-foreground">Extract</strong> and paste a YouTube URL, channel, or playlist</p>
            </div>
            <div className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                3
              </span>
              <p>View extracted know-how in your <strong className="text-foreground">Knowledge Base</strong></p>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

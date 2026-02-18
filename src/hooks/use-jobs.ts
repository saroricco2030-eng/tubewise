"use client"

import { useState, useEffect, useCallback } from "react"

interface JobItem {
  id: string
  youtube_video_id: string
  title: string | null
  status: string
  step: string | null
  error_message: string | null
}

interface Job {
  id: string
  job_type: string
  source_url: string
  status: string
  total_videos: number
  processed_videos: number
  failed_videos: number
  metadata: Record<string, unknown> | null
  created_at: string
}

interface JobDetail {
  job: Job
  items: JobItem[]
}

export function useJobPolling(jobId: string | null) {
  const [detail, setDetail] = useState<JobDetail | null>(null)
  const [isPolling, setIsPolling] = useState(false)

  const fetchStatus = useCallback(async () => {
    if (!jobId) return
    const res = await fetch(`/api/jobs?id=${jobId}`)
    if (!res.ok) return
    const data = await res.json()
    setDetail(data)
    return data
  }, [jobId])

  const processNext = useCallback(async () => {
    if (!jobId) return
    await fetch("/api/jobs/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    })
  }, [jobId])

  useEffect(() => {
    if (!jobId) return
    setIsPolling(true)

    const run = async () => {
      // Trigger processing
      await processNext()
      // Fetch updated status
      const data = await fetchStatus()

      if (data?.job?.status === "completed" || data?.job?.status === "failed" || data?.job?.status === "cancelled") {
        setIsPolling(false)
        return
      }
    }

    run()
    const interval = setInterval(run, 3000)

    return () => {
      clearInterval(interval)
      setIsPolling(false)
    }
  }, [jobId, fetchStatus, processNext])

  return { detail, isPolling }
}

export function useJobsList() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)

  const fetchJobs = useCallback(async () => {
    const res = await fetch("/api/jobs")
    if (res.ok) {
      const data = await res.json()
      setJobs(data.jobs ?? [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchJobs()
  }, [fetchJobs])

  return { jobs, loading, refresh: fetchJobs }
}

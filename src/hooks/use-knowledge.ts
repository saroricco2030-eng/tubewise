"use client"

import useSWR from "swr"
import { createClient } from "@/lib/supabase/client"
import type { Summary, Video } from "@/types/database"

interface KnowledgeFilters {
  search: string
  tags: string[]
}

export interface SummaryWithVideo extends Summary {
  videos: Video
}

async function fetchSummaries(filters: KnowledgeFilters): Promise<SummaryWithVideo[]> {
  const supabase = createClient()

  let query = supabase
    .from("summaries")
    .select("*, videos(*)")
    .order("created_at", { ascending: false })

  if (filters.search) {
    query = query.or(
      `title.ilike.%${filters.search}%,summary.ilike.%${filters.search}%`
    )
  }

  const { data, error } = await query

  if (error) throw error
  return (data ?? []) as unknown as SummaryWithVideo[]
}

export function useKnowledge(filters: KnowledgeFilters) {
  const key = filters.search || filters.tags.length > 0
    ? ["knowledge", filters.search, filters.tags.join(",")]
    : ["knowledge"]

  const { data, error, isLoading, mutate } = useSWR(
    key,
    () => fetchSummaries(filters),
    {
      revalidateOnFocus: false,
      dedupingInterval: 2000,
    }
  )

  return {
    summaries: data ?? [],
    isLoading,
    error,
    refresh: mutate,
  }
}

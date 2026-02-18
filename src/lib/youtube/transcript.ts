import { getSubtitles } from "youtube-caption-extractor"
import type { TranscriptResult, SubtitleEntry } from "@/types/youtube"

export async function extractTranscript(
  videoId: string,
  lang = "ko"
): Promise<TranscriptResult> {
  // Try requested language first
  let subtitles = await tryGetSubtitles(videoId, lang)

  // Fallback to English if requested language fails
  if (!subtitles.length && lang !== "en") {
    subtitles = await tryGetSubtitles(videoId, "en")
    if (subtitles.length) {
      lang = "en"
    }
  }

  // Fallback: try without specifying language (auto-generated)
  if (!subtitles.length) {
    subtitles = await tryGetSubtitles(videoId, "")
    lang = "auto"
  }

  if (!subtitles.length) {
    throw new Error(`No subtitles available for video: ${videoId}`)
  }

  const entries: SubtitleEntry[] = subtitles.map((s) => ({
    start: s.start,
    dur: s.dur,
    text: s.text,
  }))

  const fullText = entries.map((e) => e.text).join(" ")

  return {
    videoId,
    language: lang,
    subtitles: entries,
    fullText,
  }
}

async function tryGetSubtitles(
  videoId: string,
  lang: string
): Promise<Array<{ start: string; dur: string; text: string }>> {
  try {
    const result = await getSubtitles({ videoID: videoId, lang })
    return result ?? []
  } catch {
    return []
  }
}

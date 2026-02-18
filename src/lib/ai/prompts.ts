const KNOWLEDGE_EXTRACTION_TEMPLATE = `당신은 교육 콘텐츠 분석 전문가입니다.
아래 YouTube 강의 자막을 분석하여 **반드시 아래 JSON 형식**으로만 응답하세요.
마크다운이나 설명 없이, JSON만 출력하세요.

{
  "title": "강의 핵심을 담은 제목 (한 줄)",
  "summary": "핵심 요약 3-5문장",
  "keyPoints": ["핵심 포인트 1", "핵심 포인트 2", ...],
  "knowHow": [
    {
      "title": "노하우/팁 제목",
      "description": "구체적 설명",
      "steps": ["단계1", "단계2"]
    }
  ],
  "actionItems": ["바로 실행 가능한 행동 1", "행동 2", ...],
  "suggestedTags": ["태그1", "태그2", "태그3"]
}

규칙:
- keyPoints는 5-10개
- knowHow는 실무에서 바로 적용 가능한 구체적 방법론 위주
- actionItems는 이 강의를 듣고 바로 실행할 수 있는 것
- suggestedTags는 3-5개 (카테고리/주제 분류용)
- 모든 내용은 한국어로 작성

---
영상 제목: {title}

자막 내용:
{transcript}`

const MAX_TRANSCRIPT_CHARS = 100_000

export function buildPrompt(title: string, transcript: string): string {
  const trimmed =
    transcript.length > MAX_TRANSCRIPT_CHARS
      ? transcript.slice(0, MAX_TRANSCRIPT_CHARS) + "\n\n[자막이 길어 일부만 포함됨]"
      : transcript

  return KNOWLEDGE_EXTRACTION_TEMPLATE
    .replace("{title}", title)
    .replace("{transcript}", trimmed)
}

export function buildManualPrompt(title: string, transcript: string): string {
  return buildPrompt(title, transcript)
}

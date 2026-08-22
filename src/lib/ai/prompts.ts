import { MAX_ANSWER_CHARS, MAX_CARDS, RECOMMENDED_MIN_CARDS } from "./schemas"

/**
 * 지식 추출 프롬프트.
 *
 * 요약만 만들던 이전 버전과 달라진 지점과 근거:
 *
 *  · 요약을 **읽는 것**은 인지적 오프로딩이고 학습이 아니다. 스스로 인출(retrieval)해야
 *    남는다. 그래서 산출물에 회상 문항이 포함된다.
 *    (Dunlosky et al. 계열 리뷰에서 practice testing·distributed practice 가 최상위 기법)
 *  · 한 카드에 두 가지를 담으면 둘 다 흐려진다 — SuperMemo "minimum information principle".
 *  · 자동 생성 카드는 "그럴듯한데 미묘하게 틀린" 형태로 실패한다. 그래서 모든 카드가
 *    자막 원문 인용 + 타임스탬프를 갖게 강제하고, 코드가 인용의 실재를 다시 검증한다
 *    (lib/ai/evidence.ts).
 *  · Bloom 수준을 선언하게 하지 않으면 전부 단순 암기로 쏠린다.
 *
 * 출력 형식은 여기서 지시하지 않는다 — structured outputs 가 스키마로 강제한다.
 * 형식 지시문과 스키마가 둘 다 있으면 어긋날 때 어느 쪽이 참인지 알 수 없다.
 */

const INSTRUCTIONS = `당신은 교육 콘텐츠 분석 전문가입니다. 아래 YouTube 강의 자막을 분석합니다.

자막에는 [123] 형태로 초 단위 타임스탬프가 중간중간 표시되어 있습니다.

## 반드시 지킬 것

1. 자막에 없는 내용을 만들지 않습니다. 자막이 다루지 않은 주제는 비워 둡니다.
2. 모든 카드의 sourceQuote 는 자막에서 **글자 그대로** 옮깁니다. 다듬거나 요약하지 않습니다.
   원문 그대로여야 코드가 근거를 대조할 수 있습니다.
3. sourceStartSeconds 는 그 인용 **직전에 나온 [초] 표시**의 숫자를 씁니다. 추측하지 않습니다.
4. 자막 품질이 나빠 근거를 댈 수 없으면 카드 수를 줄입니다. 억지로 채우지 않습니다.

## 카드 작성 규칙

- 한 카드는 한 가지만 묻습니다. 두 가지를 묻고 싶으면 두 장으로 나눕니다.
- answer 는 ${MAX_ANSWER_CHARS}자 이내의 단일 사실입니다. 문단을 넣지 않습니다.
- question 은 자막을 보지 않고도 뜻이 통해야 합니다. "위에서 말한 그것은?" 같은 표현은 금지입니다.
- 인지 수준을 섞습니다. 전부 remember 이면 실패입니다.
    remember   용어·수치·정의
    understand 이유·원리 설명
    apply      구체 상황에 적용
    analyze    비교·대조·인과 분해
- ${RECOMMENDED_MIN_CARDS}~${MAX_CARDS}장을 권장합니다. 자막이 짧거나 근거를 댈 수 없으면
  그보다 적게 만듭니다 — 억지로 채우는 것보다 적은 편이 낫습니다.

## 나머지 필드

- summary 는 3~5문장.
- keyPoints 는 이 강의를 다시 안 봐도 되게 하는 핵심 명제.
- knowHow 는 실무에서 바로 적용 가능한 방법론만. 추상적 조언은 넣지 않습니다.
- actionItems 는 이 강의를 듣고 오늘 실행할 수 있는 것.
- 모든 서술은 한국어로 작성합니다.`

/**
 * 자막이 컨텍스트를 넘지 않도록 자를 때, **어디서 잘렸는지 모델과 사용자 모두에게 알린다.**
 * 조용히 자르면 뒷부분을 다루지 않은 요약이 "완전한 요약" 으로 보인다.
 */
export const MAX_TRANSCRIPT_CHARS = 200_000

export interface PreparedTranscript {
  text: string
  wasTruncated: boolean
  originalCharacterCount: number
}

export function prepareTranscript(timedText: string): PreparedTranscript {
  if (timedText.length <= MAX_TRANSCRIPT_CHARS) {
    return { text: timedText, wasTruncated: false, originalCharacterCount: timedText.length }
  }

  // 문장 중간에서 끊기지 않게 마지막 공백까지만 남긴다.
  const head = timedText.slice(0, MAX_TRANSCRIPT_CHARS)
  const lastBreak = head.lastIndexOf(" ")
  const body = lastBreak > MAX_TRANSCRIPT_CHARS * 0.9 ? head.slice(0, lastBreak) : head

  return {
    text: `${body}\n\n[자막이 길어 여기까지만 포함되었습니다. 이후 구간은 분석되지 않았습니다.]`,
    wasTruncated: true,
    originalCharacterCount: timedText.length,
  }
}

/**
 * 지시문과 자료를 합친다.
 *
 * 🔴 `String.prototype.replace` 를 쓰지 않는다. 치환 문자열 안의 `$&` `$'` `` $` `` `$1` 은
 * 특수 패턴으로 해석되어, 자막이나 제목에 `$` 가 들어오면 내용이 조용히 뒤바뀐다.
 * 문자열을 이어붙이는 편이 짧고 그런 함정이 없다.
 */
export function buildExtractionPrompt(videoTitle: string, preparedTranscript: string): string {
  return [
    INSTRUCTIONS,
    "",
    "---",
    `영상 제목: ${videoTitle}`,
    "",
    "자막:",
    preparedTranscript,
  ].join("\n")
}

/**
 * 수동 모드용 프롬프트. 사용자가 이걸 복사해 다른 AI 에 붙여넣고 결과를 되가져온다.
 * 서버 호출 경로와 달리 structured outputs 가 없으므로 **여기서만** 출력 형식을 지시한다.
 */
export function buildManualPrompt(videoTitle: string, preparedTranscript: string): string {
  return [
    buildExtractionPrompt(videoTitle, preparedTranscript),
    "",
    "---",
    "## 출력 형식",
    "설명이나 마크다운 없이, 아래 키를 가진 JSON 객체 하나만 출력합니다.",
    "",
    "{",
    '  "title": "…",',
    '  "summary": "…",',
    '  "keyPoints": ["…"],',
    '  "knowHow": [{ "title": "…", "description": "…", "steps": ["…"] }],',
    '  "actionItems": ["…"],',
    '  "suggestedTags": ["…"],',
    '  "cards": [{',
    '    "question": "…", "answer": "…",',
    '    "sourceQuote": "자막 원문 그대로", "sourceStartSeconds": 123,',
    '    "bloomLevel": "remember | understand | apply | analyze"',
    "  }]",
    "}",
  ].join("\n")
}

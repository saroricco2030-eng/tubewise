/**
 * Origin(CSRF) 판정 — 순수 함수. I/O 없음.
 *
 * guard.ts 안에 private 함수로 있던 것을 꺼냈다. CSRF 판정은 이 앱에서 상태를 바꾸는
 * 모든 요청이 통과하는 관문인데, 테스트가 하나도 없었다 — `Request` 객체만 있으면
 * 순수하게 검증할 수 있는데도 그랬다.
 */

export interface OriginCheckInput {
  /** 요청 URL. 프록시 뒤에서는 내부 호스트일 수 있다. */
  requestUrl: string
  /** `Origin` 헤더. 없으면 null. */
  origin: string | null
  /** `Referer` 헤더. Origin 이 없을 때의 대체. */
  referer: string | null
  /** 배포 URL. 프록시 뒤에서 requestUrl 이 내부 호스트일 때 필요하다. */
  configuredSiteUrl?: string | null
}

export type OriginVerdict =
  /** 같은 오리진이거나 허용 목록에 있다. */
  | "same-origin"
  /** Origin·Referer 가 둘 다 없다 — 브라우저 폼 전송이 아니다(서버 대 서버·curl). */
  | "no-origin-header"
  /** 다른 오리진에서 왔다. */
  | "cross-origin"
  /** 헤더가 URL 로 파싱되지 않는다. */
  | "malformed"

export function checkOrigin(input: OriginCheckInput): OriginVerdict {
  const candidate = input.origin ?? input.referer
  if (!candidate) return "no-origin-header"

  let requestOrigin: string
  try {
    requestOrigin = new URL(input.requestUrl).origin
  } catch {
    return "malformed"
  }

  let candidateOrigin: string
  try {
    candidateOrigin = new URL(candidate).origin
  } catch {
    return "malformed"
  }

  if (candidateOrigin === requestOrigin) return "same-origin"

  // 프록시 뒤에서는 requestUrl 이 내부 호스트일 수 있다. 배포 URL 을 허용 목록에 둔다.
  if (input.configuredSiteUrl) {
    try {
      if (candidateOrigin === new URL(input.configuredSiteUrl).origin) return "same-origin"
    } catch {
      // 설정값이 깨졌다고 요청을 통과시키지 않는다. 아래로 떨어진다.
    }
  }

  return "cross-origin"
}

/**
 * 상태를 바꾸는 요청을 허용할 것인가.
 *
 * `no-origin-header` 를 허용하는 것은 **의도적인 선택**이다. 쿠키 기반 CSRF 공격은
 * 브라우저에서 나오므로 항상 Origin 또는 Referer 를 동반한다. 이걸 막으면 서버 대 서버
 * 호출과 curl 이 전부 막힌다.
 *
 * ⚠️ 이 전제는 브라우저 동작에 대한 것이고, 우리가 검증한 것이 아니다(등급 CLAIMED).
 * 더 강한 보장이 필요하면 Origin 헤더를 필수로 만들고, 그 대가로 비브라우저 클라이언트가
 * 헤더를 붙이게 해야 한다.
 */
export function isMutationAllowed(verdict: OriginVerdict): boolean {
  return verdict === "same-origin" || verdict === "no-origin-header"
}

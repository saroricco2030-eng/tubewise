import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import {
  clearUserSecret,
  readSecretStatuses,
  writeUserSecret,
  type SecretProvider,
} from "@/lib/secrets/store"

/**
 * API 키 저장/삭제. **읽기는 없다** — 저장된 키는 어떤 경로로도 브라우저로 돌아가지 않는다.
 * 이전 Settings 화면은 저장된 키 전체를 그대로 다시 내려받아 input 에 채웠다.
 */

const ProviderSchema = z.enum(["anthropic", "youtube"])

const BodySchema = z.object({
  provider: ProviderSchema,
  // 빈 문자열은 "지우기" 를 뜻한다. 의도를 값의 모양이 아니라 action 으로 받는다.
  action: z.enum(["set", "clear"]),
  value: z.string().max(500).optional(),
})

/** 형식 검사. 잘못된 키를 저장해두고 요약 단계에서 401 로 만나는 것보다 여기서 막는 편이 낫다. */
const KEY_SHAPES: Record<SecretProvider, { pattern: RegExp; hint: string }> = {
  anthropic: { pattern: /^sk-ant-[A-Za-z0-9_-]{20,}$/, hint: "sk-ant- 으로 시작해야 합니다" },
  youtube: { pattern: /^AIza[A-Za-z0-9_-]{20,}$/, hint: "AIza 로 시작해야 합니다" },
}

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  try {
    return NextResponse.json({ secrets: await readSecretStatuses(guard.user.id) })
  } catch (error) {
    return failureResponse(error, "Failed to read API key status")
  }
}

export async function POST(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const body = BodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json(
      { error: body.error.issues[0]?.message ?? "Invalid body" },
      { status: 400 }
    )
  }

  const { provider, action, value } = body.data

  try {
    if (action === "clear") {
      return NextResponse.json({ secret: await clearUserSecret(guard.user.id, provider) })
    }

    const trimmed = value?.trim() ?? ""
    if (!trimmed) {
      return NextResponse.json({ error: "키 값이 비어 있습니다." }, { status: 400 })
    }
    const shape = KEY_SHAPES[provider]
    if (!shape.pattern.test(trimmed)) {
      return NextResponse.json(
        { error: `${provider} 키 형식이 아닙니다 — ${shape.hint}.` },
        { status: 400 }
      )
    }

    return NextResponse.json({ secret: await writeUserSecret(guard.user.id, provider, trimmed) })
  } catch (error) {
    return failureResponse(error, "Failed to save the API key")
  }
}

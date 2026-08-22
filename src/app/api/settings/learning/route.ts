import { NextResponse } from "next/server"
import { z } from "zod"

import {
  DAILY_NEW_CARD_LIMIT_BOUNDS,
  DEFAULT_DAILY_NEW_CARD_LIMIT,
  DEFAULT_LEECH_LAPSE_THRESHOLD,
  LEECH_LAPSE_THRESHOLD_BOUNDS,
} from "@/lib/learning/defaults"
import { failureResponse, guardRequest } from "@/lib/http/guard"

/**
 * 학습 설정.
 *
 * 두 값 모두 **제품 결정값이지 표준이 아니다**. 그래서 코드 상수가 아니라 사용자 설정으로 둔다 —
 * 상수로 박으면 다음 사람이 이 숫자를 근거 있는 임계치로 오해한다.
 * 범위는 DB CHECK 제약(003)과 같은 값을 쓴다. 두 곳이 갈리면 한쪽이 조용히 무의미해진다.
 */

const PatchSchema = z.object({
  dailyNewCardLimit: z
    .number()
    .int()
    .min(DAILY_NEW_CARD_LIMIT_BOUNDS.min)
    .max(DAILY_NEW_CARD_LIMIT_BOUNDS.max)
    .optional(),
  leechLapseThreshold: z
    .number()
    .int()
    .min(LEECH_LAPSE_THRESHOLD_BOUNDS.min)
    .max(LEECH_LAPSE_THRESHOLD_BOUNDS.max)
    .optional(),
})

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  try {
    const { data, error } = await guard.supabase
      .from("profiles")
      .select("daily_new_card_limit, leech_lapse_threshold")
      .eq("id", guard.user.id)
      .maybeSingle()

    if (error) throw new Error(error.message)

    return NextResponse.json({
      settings: {
        dailyNewCardLimit: data?.daily_new_card_limit ?? DEFAULT_DAILY_NEW_CARD_LIMIT,
        leechLapseThreshold: data?.leech_lapse_threshold ?? DEFAULT_LEECH_LAPSE_THRESHOLD,
      },
      bounds: {
        dailyNewCardLimit: DAILY_NEW_CARD_LIMIT_BOUNDS,
        leechLapseThreshold: LEECH_LAPSE_THRESHOLD_BOUNDS,
      },
    })
  } catch (error) {
    return failureResponse(error, "학습 설정을 불러오지 못했습니다")
  }
}

export async function PATCH(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const body = PatchSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return NextResponse.json(
      { error: body.error.issues[0]?.message ?? "잘못된 값입니다" },
      { status: 400 }
    )
  }

  const patch: Record<string, number> = {}
  if (body.data.dailyNewCardLimit !== undefined) {
    patch.daily_new_card_limit = body.data.dailyNewCardLimit
  }
  if (body.data.leechLapseThreshold !== undefined) {
    patch.leech_lapse_threshold = body.data.leechLapseThreshold
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "바꿀 값이 없습니다" }, { status: 400 })
  }

  try {
    const { data, error } = await guard.supabase
      .from("profiles")
      .update(patch)
      .eq("id", guard.user.id)
      .select("daily_new_card_limit, leech_lapse_threshold")
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) return NextResponse.json({ error: "프로필을 찾을 수 없습니다" }, { status: 404 })

    return NextResponse.json({
      settings: {
        dailyNewCardLimit: data.daily_new_card_limit,
        leechLapseThreshold: data.leech_lapse_threshold,
      },
    })
  } catch (error) {
    return failureResponse(error, "학습 설정을 저장하지 못했습니다")
  }
}

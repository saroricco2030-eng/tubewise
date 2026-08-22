import { NextResponse } from "next/server"
import { z } from "zod"

import { failureResponse, guardRequest } from "@/lib/http/guard"
import { buildInventory } from "@/lib/knowledge/inventory"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * 계정 조회 · 삭제.
 *
 * GET  — 지우면 무엇이 사라지는지 종류별로 센다. 화면의 확인 문구가 여기서 온다.
 * DELETE — 계정과 모든 데이터를 지운다. 되돌릴 수 없다.
 *
 * 안전장치:
 *   ① 확인 문자열을 정확히 타이핑해야 한다. 버튼 한 번으로는 지워지지 않는다.
 *   ② 세지 못한 테이블이 하나라도 있으면 **거부한다.** 무엇이 사라지는지 말할 수 없는
 *      상태에서 "전부 지웁니다" 라고 하면 그건 약속이 아니라 추측이다.
 *   ③ 삭제 후 남은 것이 없는지 다시 센다. 오류가 없다는 것은 성공했다는 뜻이 아니다.
 */

export const CONFIRMATION_PHRASE = "계정을 삭제합니다"

const DeleteSchema = z.object({
  confirmation: z.string(),
})

export async function GET(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  try {
    const inventory = await buildInventory(guard.supabase, guard.user.id)
    return NextResponse.json({
      user: { id: guard.user.id, email: guard.user.email, createdAt: guard.user.created_at },
      inventory,
      confirmationPhrase: CONFIRMATION_PHRASE,
    })
  } catch (error) {
    return failureResponse(error, "계정 정보를 불러오지 못했습니다")
  }
}

export async function DELETE(request: Request) {
  const guard = await guardRequest(request, "externalFetch")
  if (!guard.ok) return guard.response

  const body = DeleteSchema.safeParse(await request.json().catch(() => null))
  if (!body.success || body.data.confirmation !== CONFIRMATION_PHRASE) {
    return NextResponse.json(
      { error: `확인 문구가 일치하지 않습니다. "${CONFIRMATION_PHRASE}" 를 정확히 입력해 주세요.` },
      { status: 400 }
    )
  }

  try {
    const inventory = await buildInventory(guard.supabase, guard.user.id)

    if (inventory.hasUncountable) {
      const failed = inventory.entries.filter((entry) => entry.count === null)
      return NextResponse.json(
        {
          error:
            "삭제할 데이터를 전부 세지 못했습니다. 무엇이 사라지는지 말할 수 없는 상태에서는 지우지 않습니다.",
          uncountable: failed.map((entry) => ({ label: entry.label, reason: entry.error })),
        },
        { status: 503 }
      )
    }

    // auth.users 를 지우면 profiles → 나머지 전부가 CASCADE 로 따라간다.
    // 그 연쇄가 스키마에 실제로 있는지는 001·002 에서 확인했다.
    const admin = createAdminClient()
    const { error: deleteError } = await admin.auth.admin.deleteUser(guard.user.id)
    if (deleteError) throw new Error(deleteError.message)

    // 사후 검증 — 정말 사라졌는가. 남았다면 그 사실을 그대로 답한다.
    const after = await buildInventory(admin, guard.user.id)
    const leftovers = after.entries.filter((entry) => (entry.count ?? 0) > 0)

    return NextResponse.json({
      deleted: inventory.entries.map((entry) => ({ label: entry.label, count: entry.count })),
      verified: leftovers.length === 0 && !after.hasUncountable,
      leftovers: leftovers.map((entry) => ({ label: entry.label, count: entry.count })),
    })
  } catch (error) {
    return failureResponse(error, "계정을 삭제하지 못했습니다")
  }
}

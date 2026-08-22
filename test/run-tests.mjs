#!/usr/bin/env node
/**
 * 테스트 러너 래퍼.
 *
 * 왜 `node --test "src/**\/*.test.ts"` 를 그대로 쓰지 않는가:
 * 글롭이 **아무것도 매치하지 않아도 node --test 는 종료코드 0** 을 낸다(실측 확인).
 * 테스트 파일이 이동·개명되거나 글롭이 깨지는 순간 테스트 게이트가 조용히 꺼지고
 * CI 는 계속 초록으로 남는다 — "한 번도 실패한 적 없는 검사" 가 파이프라인 층에서 재현된다.
 *
 * 그래서 여기서 두 가지를 강제한다:
 *   ① 발견한 테스트 파일 수가 하한 미만이면 **실패**한다.
 *   ② 실행 결과의 통과 수가 0 이면 **실패**한다.
 *
 * 하한은 "현재 있는 파일 수" 가 아니라 그보다 낮은 안전선이다 — 파일을 합치거나 나눌 때
 * 매번 이 숫자를 고쳐야 한다면 사람들은 결국 숫자를 지운다.
 */

import { spawnSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const projectRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..")
const srcRoot = join(projectRoot, "src")

/**
 * 이 값 아래로 떨어지면 무언가 사라진 것이다. 파일 수가 아니라 안전선이다.
 *
 * 🔴 실측(파일 12 · 통과 182)과 너무 벌어지면 게이트는 아무것도 안 본다 —
 * 파일 절반이 사라져도 6 을 넘으므로 초록이었다.
 * 하한은 통과 수 150(실측 182의 82%) · 파일 수 11(실측 12의 92%) 이다 —
 * 파일 수는 합치기·나누기가 상시 일어나므로 더 느슬하게 잡는다.
 * 테스트를 **의도적으로** 줄일 때만 이 숫자를 내리고, 왜 줄였는지 커밋에 적는다.
 */
const MIN_TEST_FILES = 11
const MIN_PASSING_TESTS = 150

/**
 * 파일이 **실제로 검사를 담고 있는지** 본다.
 *
 * 파일 수만 세면 `touch src/x.test.ts` 로 게이트를 통과시킬 수 있다. 그건 정확히
 * 이 러너가 막으려던 실패(한 번도 실패한 적 없는 검사)의 다른 얼굴이다.
 */
const TEST_CALL = /^\s*(?:await\s+)?(?:test|it|describe)\s*\(/m

function findTestFiles(dir) {
  const found = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      found.push(...findTestFiles(full))
    } else if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) {
      found.push(full)
    }
  }
  return found
}

const testFiles = findTestFiles(srcRoot)

const emptyTestFiles = testFiles.filter((file) => !TEST_CALL.test(readFileSync(file, "utf8")))
if (emptyTestFiles.length > 0) {
  console.error(
    "검사를 담지 않은 테스트 파일이 있습니다 — 파일 수만 채우고 아무것도 보지 않습니다:\n" +
      emptyTestFiles.map((f) => `  ${relative(projectRoot, f)}`).join("\n")
  )
  process.exit(1)
}

if (testFiles.length < MIN_TEST_FILES) {
  console.error(
    `테스트 파일이 ${testFiles.length}개뿐입니다 (최소 ${MIN_TEST_FILES}개).\n` +
      "파일이 사라졌거나 탐색 경로가 깨졌습니다. 게이트를 통과시키지 않습니다."
  )
  process.exit(1)
}

const result = spawnSync(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "./test/resolve-hooks.mjs",
    "--test",
    ...testFiles.map((f) => relative(projectRoot, f)),
  ],
  { cwd: projectRoot, stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" }
)

process.stdout.write(result.stdout ?? "")

const passMatch = /^ℹ pass (\d+)$/m.exec(result.stdout ?? "")
const passCount = passMatch ? Number(passMatch[1]) : 0

if (result.status !== 0) process.exit(result.status ?? 1)

if (passCount < MIN_PASSING_TESTS) {
  console.error(
    `\n통과한 테스트가 ${passCount}개뿐입니다 (최소 ${MIN_PASSING_TESTS}개).\n` +
      "러너가 파일을 찾았지만 실제로 실행하지 못했을 수 있습니다."
  )
  process.exit(1)
}

console.log(`\n게이트 통과 — 테스트 파일 ${testFiles.length}개 · 통과 ${passCount}개`)

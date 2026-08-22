import { registerHooks } from "node:module"
import { existsSync, statSync } from "node:fs"
import { dirname, resolve as resolvePath } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/**
 * Node 내장 테스트 러너용 모듈 해석 훅.
 *
 * 왜 필요한가: 앱 코드는 Next.js 관례대로 확장자 없이(`./schemas`) 그리고 별칭으로(`@/lib/…`)
 * import 한다. Node 의 ESM 해석기는 둘 다 모르므로 그대로는 테스트가 돌지 않는다.
 *
 * 두 가지 선택지가 있었다:
 *   ① 테스트를 위해 앱 코드의 import 를 바꾼다 — 프로덕션 코드를 테스트 도구에 맞추는 것이다.
 *   ② 러너 쪽을 앱에 맞춘다 — 이 파일.
 * ② 를 골랐다. 테스트가 실제 배포되는 코드와 같은 파일을 읽어야 의미가 있다.
 *
 * `--conditions=react-server` 와 함께 쓴다. 그래야 `server-only` 패키지가
 * "클라이언트에서 import 됐다" 며 던지는 대신 빈 모듈로 해석된다.
 */

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const srcRoot = resolvePath(projectRoot, "src")

/** tsconfig 의 paths 와 같은 매핑. 두 곳이 갈리면 테스트만 조용히 다른 파일을 읽는다. */
const ALIAS_PREFIX = "@/"

/** 확장자 없는 지정자에 붙여볼 후보. 순서가 우선순위다. */
const EXTENSION_CANDIDATES = [".ts", ".tsx", ".mts", ".js", ".mjs"]
const INDEX_CANDIDATES = EXTENSION_CANDIDATES.map((ext) => `/index${ext}`)

function firstExisting(basePath) {
  // existsSync 는 디렉터리에도 참이다. 그대로 반환하면 디렉터리 URL 이 나가고
  // index 후보 루프는 영원히 도달하지 않는 죽은 분기가 된다.
  // (endsWith("/") 가드는 Windows 에서 resolvePath 가 "\\" 를 내므로 무용지물이었다.)
  if (existsSync(basePath) && statSync(basePath).isFile()) {
    return basePath
  }
  for (const ext of EXTENSION_CANDIDATES) {
    const candidate = basePath + ext
    if (existsSync(candidate)) return candidate
  }
  for (const suffix of INDEX_CANDIDATES) {
    const candidate = basePath + suffix
    if (existsSync(candidate)) return candidate
  }
  return null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // ① @/ 별칭 → src/
    if (specifier.startsWith(ALIAS_PREFIX)) {
      const target = firstExisting(resolvePath(srcRoot, specifier.slice(ALIAS_PREFIX.length)))
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
    }

    // ② 확장자 없는 상대 경로
    if (specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      const parentPath = context.parentURL?.startsWith("file:")
        ? dirname(fileURLToPath(context.parentURL))
        : projectRoot
      const target = firstExisting(resolvePath(parentPath, specifier))
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
    }

    return nextResolve(specifier, context)
  },
})

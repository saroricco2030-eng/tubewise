import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { extractVideoId, parseBulkUrls, parseYouTubeURL } from "./parser"

describe("parseYouTubeURL — 영상", () => {
  const VIDEO_URLS = [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/v/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
  ]

  for (const url of VIDEO_URLS) {
    test(`영상 id 를 뽑는다: ${url}`, () => {
      const parsed = parseYouTubeURL(url)
      assert.equal(parsed.type, "video")
      assert.equal(parsed.videoId, "dQw4w9WgXcQ")
    })
  }

  test("영상 + 재생목록이 같이 오면 영상으로 보고 재생목록도 기록한다", () => {
    const parsed = parseYouTubeURL("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123")
    assert.equal(parsed.type, "video")
    assert.equal(parsed.videoId, "dQw4w9WgXcQ")
    assert.equal(parsed.playlistId, "PLabc123")
  })

  test("타임스탬프가 붙어도 영향받지 않는다", () => {
    assert.equal(extractVideoId("https://youtu.be/dQw4w9WgXcQ?t=90"), "dQw4w9WgXcQ")
    assert.equal(extractVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s"), "dQw4w9WgXcQ")
  })
})

/**
 * 🔴 아래 두 describe 는 라운드 2 에서 추가됐다.
 *
 * 라운드 1 은 "영상을 재생목록보다 먼저 본다" 로 고쳤다고 **보고했지만 테스트가 0개**였고,
 * 그 수정이 `embed/videoseries?list=` 를 영상으로 잘못 분류하는 회귀를 만들었다.
 * 여기서 고정하는 것은 주장한 성질 그 자체다 — 경로에 영상 ID 가 있으면 `?list=` 가 붙어도
 * 영상이고, 경로에 영상 ID 가 없으면 재생목록이다.
 */
describe("parseYouTubeURL — 영상 ID 가 경로에 있는 네 형태 + ?list=", () => {
  const cases: Array<[string, string]> = [
    ["https://youtu.be/dQw4w9WgXcQ?list=PLabc123", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ?list=PLabc123", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/v/dQw4w9WgXcQ?list=PLabc123", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ?list=PLabc123", "dQw4w9WgXcQ"],
  ]

  for (const [url, expectedId] of cases) {
    test(url, () => {
      const parsed = parseYouTubeURL(url)
      assert.equal(parsed.type, "video")
      assert.equal(parsed.videoId, expectedId)
      // 재생목록 정보는 버리지 않는다 — 영상이라는 판정과 별개다.
      assert.equal(parsed.playlistId, "PLabc123")
    })
  }
})

describe("parseYouTubeURL — 경로에 영상 ID 가 없으면 재생목록", () => {
  test("embed/videoseries 는 영상이 아니다 (라운드 1 이 만든 회귀)", () => {
    const parsed = parseYouTubeURL("https://www.youtube.com/embed/videoseries?list=PLabc123")
    assert.equal(parsed.type, "playlist")
    assert.equal(parsed.playlistId, "PLabc123")
    assert.equal(parsed.videoId, undefined)
  })
})

describe("parseYouTubeURL — 채널·재생목록", () => {
  test("채널 ID", () => {
    const parsed = parseYouTubeURL("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv")
    assert.equal(parsed.type, "channel")
    assert.equal(parsed.channelId, "UCabcdefghijklmnopqrstuv")
    assert.equal(parsed.channelHandle, undefined)
  })

  test("@핸들", () => {
    const parsed = parseYouTubeURL("https://www.youtube.com/@someteacher")
    assert.equal(parsed.type, "channel")
    assert.equal(parsed.channelHandle, "someteacher")
    assert.equal(parsed.channelId, undefined)
  })

  test("재생목록만 있는 URL", () => {
    const parsed = parseYouTubeURL("https://www.youtube.com/playlist?list=PLabc123")
    assert.equal(parsed.type, "playlist")
    assert.equal(parsed.playlistId, "PLabc123")
  })
})

describe("parseYouTubeURL — 인식 불가", () => {
  const REJECTED = [
    "",
    "   ",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://vimeo.com/123456",
    // 12자 토큰의 앞 11자를 잘라 쓰면 존재하지 않는 영상으로 조용히 이동한다.
    "https://youtu.be/dQw4w9WgXcQZZ",
  ]

  for (const url of REJECTED) {
    test(`거부: ${url}`, () => {
      assert.notEqual(parseYouTubeURL(url).type, "video")
    })
  }

  test("extractVideoId 는 영상이 아니면 null", () => {
    assert.equal(extractVideoId("https://www.youtube.com/playlist?list=PLabc123"), null)
    assert.equal(extractVideoId("https://example.com"), null)
    assert.equal(extractVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ")
  })
})

describe("parseBulkUrls", () => {
  test("줄바꿈과 쉼표를 모두 구분자로 본다", () => {
    const parsed = parseBulkUrls(
      "https://youtu.be/dQw4w9WgXcQ,https://www.youtube.com/playlist?list=PLabc123\n" +
        "https://www.youtube.com/@someteacher"
    )
    assert.equal(parsed.length, 3)
    assert.equal(parsed[0].type, "video")
    assert.equal(parsed[1].type, "playlist")
    assert.equal(parsed[2].type, "channel")
  })

  test("빈 줄과 공백은 항목을 만들지 않는다", () => {
    const parsed = parseBulkUrls("\n\n  ,, \nhttps://youtu.be/dQw4w9WgXcQ\n  \n")
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0].videoId, "dQw4w9WgXcQ")
  })

  test("인식 못 한 줄도 버리지 않는다 — 화면이 무엇이 빠졌는지 말해야 한다", () => {
    const parsed = parseBulkUrls("https://youtu.be/dQw4w9WgXcQ\nnot a url")
    assert.equal(parsed.length, 2)
    assert.equal(parsed[1].type, "unknown")
    assert.equal(parsed[1].originalUrl, "not a url")
  })

  test("빈 입력은 빈 목록 — 실패가 아니다", () => {
    assert.deepEqual(parseBulkUrls(""), [])
    assert.deepEqual(parseBulkUrls("\n\n  \n"), [])
  })
})

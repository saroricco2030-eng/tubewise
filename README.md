# TubeWise

YouTube 강의에서 지식을 추출하고, **자막 근거가 붙은 회상 문항**으로 간격 반복 복습까지 이어가는 개인 학습 도구.

Next.js 16 · React 19 · Supabase · Anthropic Claude.

---

## 왜 요약만으로 끝나지 않는가

영상을 보고 요약을 읽는 것은 학습처럼 느껴지지만 대개 학습이 아니다. 매끄럽게 읽히는 감각(fluency)을
이해로 착각하는 것이 가장 흔한 실패이고, AI 요약은 그 착각을 더 매끄럽게 만든다.

그래서 이 앱은 추출 결과에 **회상 문항(learning cards)** 을 함께 만든다. 각 문항은

- 자막 원문 인용 (`source_quote`)
- 그 인용이 나오는 영상 시각 (`source_start_seconds`)
- 인지 수준 (`bloom_level`)

을 함께 저장한다. 서버는 인용문이 **자막에 실제로 존재하는지 다시 대조**하고, 찾지 못한 문항은
복습 큐에 넣지 않고 보류한다. 보류된 문항은 `/review/suspended` 에서 원문을 확인하고 되살리거나
지울 수 있다 — 되살릴 경로가 없으면 그건 보류가 아니라 조용한 삭제다.

복습 일정은 SuperMemo **SM-2** 를 그대로 구현했다 (`src/lib/learning/sm2.ts`).
원문: <https://super-memory.com/english/ol/sm2.htm>

신규 문항 유입은 하루 상한으로 제어한다 (`src/lib/learning/queue.ts`). 이게 없으면 채널 하나를
추출한 날 수천 장이 한꺼번에 만기가 되어 큐를 쓸 수 없게 된다.

---

## 설치

Node 는 **22.18 이상**이 필요하다(`package.json` 의 `engines`). 개발에 쓰는 버전은
`.nvmrc` 에 v24.13.0 으로 못박혀 있고 CI 도 그 파일을 읽는다.

22.18 이 하한인 이유: 테스트 러너가 `.ts` 파일을 Node 에 직접 넘겨 **플래그 없는 타입
스트리핑**에 의존하는데, 그 기능이 22.18 부터 기본 활성이다. 22.17 이하에서는
`npm install` 이 경고만 내고 통과한 뒤 `npm test` 에서 원인을 알기 어렵게 실패한다.

```bash
node -v                     # v22.18 이상 (nvm 이 있으면 `nvm use`)
npm install
cp env.example .env.local   # 값을 채운다
npm run dev
```

필수 환경변수는 `env.example` 에 용도와 함께 적혀 있다. 특히 두 가지는 잃어버리면 복구가 안 된다:

- `SUPABASE_SERVICE_ROLE_KEY` — 서버 전용. `NEXT_PUBLIC_` 을 붙이면 브라우저로 나간다.
- `API_KEY_ENCRYPTION_KEY` — 사용자 API 키 복호화 키. 바꾸면 기존 키를 전부 못 읽는다.

### 마이그레이션

Supabase SQL 에디터에서 **번호 순서대로** 실행한다.

⚠️ "여러 번 안전" 은 **001→006 을 순서대로 다시 도는 경우**를 말한다. 중간 파일 하나만
따로 다시 돌리면 안 된다 — 예를 들어 003 만 재실행하면 004 가 중복이라고 판단해 지운
인덱스 3개가 되살아난다. 뒤 파일이 앞 파일의 결정을 뒤집는 구간이 있다.

| 파일 | 하는 일 | 재실행 |
|---|---|---|
| `001_initial_schema.sql` | 기본 스키마 | 1회만 |
| `002_integrity_secrets_learning.sql` | `summaries` UNIQUE 복구 · 키 암호화 저장소 · 회상 문항 | 1회만 |
| `003_schema_honesty_and_controls.sql` | 죽은 테이블 활성화 · 컬럼명 정정 · 학습 유입 제어 · 검색 인덱스 · RLS WITH CHECK | 여러 번 안전 |
| `004_audit_round1_fixes.sql` | 전수검수 1차 — `profiles` 컬럼 권한 · 평문 키 컬럼 비우기 · EF 타입·제약 · 통계 RPC · 함수 `search_path` 고정 | 여러 번 안전 |
| `005_audit_round2_fixes.sql` | 전수검수 2차 — **004 의 권한 부여 순서 정정**(아래) · EF 클램프 후 제약 · 복습 이전 상태 기록 · 만기 큐 인덱스 · FK 인덱스 복구 · RPC 재작성 | 여러 번 안전 |
| `006_least_privilege.sql` | 쓰이지 않는 쓰기 권한 회수 (`user_secrets` · `profiles`) | 여러 번 안전 |

`002` 는 001 에 빠져 있던 `summaries UNIQUE(video_id, user_id)` 를 복구한다. **이 제약이 없으면
요약이 한 건도 저장되지 않는다** (Postgres 42P10).

🔴 **`005` 는 선택이 아니다.** `004` 는 `GRANT SELECT ON profiles` 를 먼저 실행한 뒤
컬럼 단위 `REVOKE` 를 걸었는데, PostgreSQL 에서 **테이블 전체 권한이 있으면 컬럼 REVOKE 는
아무 일도 하지 않는다.** 즉 004 만 적용한 상태는 평문 키 컬럼이 다시 읽히는 상태다.
005 는 `REVOKE ALL` → `GRANT (컬럼 목록)` 순서로 바로잡는다. 004 를 이미 돌렸다면 반드시 005 도 돌린다.

`002` 파일 맨 아래에는 평문 API 키 컬럼을 제거하는 `DROP COLUMN` 두 줄이 **주석 처리된 채** 있다.
되돌릴 수 없으므로 자동 실행하지 않는다 — 모든 사용자가 Settings 에서 키를 다시 저장한 것을 확인한
뒤 직접 실행한다.

---

## 검증

```bash
npm run verify
```

`typecheck` → `lint` → `test` 를 차례로 돌린다.
`.github/workflows/verify.yml` 은 푸시·PR 마다 여기에 **`build` 를 더해** 네 단계를 돌리고,
마지막에 프로덕션 의존성 audit 을 본다 — 로컬 `npm run verify` 에는 build 가 없다.

테스트는 Node 내장 러너(`node --test`)를 쓴다. 별도 러너를 넣지 않은 이유는 대상이
**네트워크·DB 를 타지 않는 모듈**이라 러너의 모킹 기능이 필요 없기 때문이고,
`test/resolve-hooks.mjs` 가 앱과 **같은 import 관례**(확장자 없음, `@/` 별칭)를 해석해 준다 —
테스트를 위해 프로덕션 코드를 바꾸지 않기 위해서다.

전부 순수 함수는 아니다 — `secret-box` 는 Node `crypto` 를, `rate-limit` 은 모듈 수준 `Map` 을
쓴다(그래서 `resetRateLimitsForTest` 가 있다). 예전에 "전부 순수 함수, I/O 없음" 이라고
적었던 것은 사실이 아니어서 고쳤다.

| 모듈 | 무엇을 고정하나 |
|---|---|
| `lib/learning/sm2.ts` | SM-2 공식 · EF 하한 · 실패 시 EF 불변 · DST 무관 날짜 산술 |
| `lib/learning/queue.ts` | 신규 유입 상한 · 로컬 하루 경계 · leech 임계 |
| `lib/knowledge/search-filter.ts` | PostgREST 필터 인젝션 방어 |
| `lib/ai/prompts.ts` | `$&` 치환 패턴 오염 회귀 · 절단 표시 |
| `lib/ai/evidence.ts` | 인용 매칭 · 정규화 · **반복 인용에서 모델 시각에 가장 가까운 출현 선택** |
| `lib/ai/cost.ts` | 비용 계산 · 소액 표기 |
| `lib/crypto/secret-box.ts` | 왕복 · nonce 재사용 금지 · 변조 탐지 · 키 검증 |
| `lib/youtube/parser.ts` | URL 형태별 파싱 · 거부 조건 · **`?list=` 가 붙은 네 형태** · `embed/videoseries` |
| `lib/http/rate-limit.ts` | 윈도우 경계(`resetAt` 정확히) · `retryAfterSeconds ≥ 1` · 사용자/버킷 격리 |
| `lib/http/origin.ts` | CSRF Origin 판정 · 서브도메인 위조 거부 |
| `lib/youtube/transcript.ts` | 타임코드 마커 · 한국어 분량 측정 · 시각 없는 조각 폐기 |
| `lib/ai/manual-mode.ts` | 수동 모드 결과 파싱 · 코드펜스·잡음 제거 |

모든 검사는 **변이 프로브**로 확인했다. 상수를 바꾸거나 이스케이프를 제거하거나 정규화를 없애면
실제로 실패한다. 통과했다는 것은 관찰이 아니다 — 실패를 심었더니 실패하는 것이 관찰이다.

`npm test` 는 `test/run-tests.mjs` 를 통과한다. 이 래퍼가 막는 것 두 가지:

- 글롭이 아무것도 매치하지 않아도 `node --test` 는 **종료코드 0** 을 낸다 → 파일 수 하한을 강제한다.
- 파일 수만 세면 빈 `.test.ts` 로 게이트를 통과시킬 수 있다 → **검사 호출이 없는 파일을 거부**한다.

하한은 통과 수 150(실측 181 의 83%) · 파일 수 11(실측 12 의 92%) 이다.
파일 수는 합치기·나누기가 상시 일어나므로 더 느슨하게 잡았다. 테스트를 의도적으로 줄일 때만
이 숫자를 내리고, 왜 줄였는지 커밋에 적는다.

---

## 알려진 한계 (숨기지 않는다)

| 항목 | 상태 |
|---|---|
| 자막 추출 경로 | YouTube Data API 에는 제3자용 자막 본문 엔드포인트가 **없다**. `youtube-caption-extractor` 는 비공개 엔드포인트를 쓴다. ToS 원문 대조는 하지 않았다(CLAIMED). 상업적·대량 사용 전 법무 검토 필요 |
| 배치 처리 | 브라우저 탭이 처리를 밀고 있다. 탭을 닫으면 남은 영상은 대기 상태로 멈춘다. 서버 워커(cron/queue)로 옮기는 것이 정답 |
| Rate limit | 프로세스 메모리 기반. 서버리스 다중 인스턴스에서는 상한이 인스턴스 수만큼 곱해진다. 교체 지점은 `lib/http/rate-limit.ts` 한 파일 |
| CSP | 기본 **report-only**. `CSP_MODE=enforce` 는 실제로 동작하는 것을 브라우저에서 확인했다(위반 0건) — 다만 nonce 를 쓰기 위해 모든 페이지가 동적 렌더링이 됐다(정적 최적화 없음) |
| CSP 리포트 수집 | 정책에 `report-uri`/`report-to` 가 **없다**. report-only 모드의 위반은 각 사용자의 브라우저 콘솔에만 남고 서버로 모이지 않는다 — 수집 엔드포인트를 정하는 것이 먼저다 |
| 스케줄러 | SM-2. FSRS 가 같은 파지율에서 복습 횟수를 줄인다는 벤치마크가 있으나 2차 출처뿐이라 채택하지 않았다. `card_reviews` 가 원본 평점을 남기므로 나중에 교체해도 카드가 리셋되지 않는다 |
| 비용 표시 | 토큰 수는 API 실측값, 금액은 **추정치**다. 단가 등급 CLAIMED(2026-06-24 캐시본). `ANTHROPIC_*_USD_PER_MTOK` 로 덮어쓸 수 있다 |
| 실기기 검증 | 코드 검증(타입·린트·테스트·빌드)만 했다. 실제 Supabase 인스턴스에서의 동작은 **사람이 확인해야 한다** |

---

## 라이선스

[MIT](LICENSE). 이 저장소의 **자체 코드**에 적용된다.

### 빌려온 코드

`src/components/ui/` 의 컴포넌트와 `src/lib/utils.ts` 의 `cn`, `src/hooks/use-mobile.ts` 는
[shadcn/ui](https://ui.shadcn.com) 레지스트리에서 생성해 저장소 안으로 복사한 것이다
(shadcn/ui © shadcn, MIT). 그 프로젝트의 배포 방식이 "복사해서 자기 코드로 쓴다" 이고
`components.json` 이 그 사실을 기록한다. 원저작권 표시를 여기 남긴다.

### 의존성

`node_modules` 의 의존성은 각자의 라이선스를 그대로 유지한다.

| 범위 | 고유 패키지 | 분포 |
|---|---|---|
| 프로덕션 (`npm ls --omit=dev --all`) | 444 | MIT 393 · ISC 24 · BSD-3 8 · Apache-2.0 7 · BSD-2 4 · BlueOak 2 · 그 밖 6 |
| dev 포함 전체 | 651 | MIT 573 · ISC 28 · Apache-2.0 20 · BSD 20 · MPL-2.0 3 · 그 밖 7 |

**GPL·AGPL·SSPL·라이선스 불명은 두 범위 모두 0건**이다. 재현 방법은 각 패키지의
`package.json` `license` 필드를 위 두 트리에 대해 세는 것이다.

⚠️ 두 가지를 밝혀 둔다.

- **이전 판의 수치가 틀렸다.** "프로덕션 의존성 650개" 라고 적었던 것은 실제로는 dev 를
  포함한 전체 트리였다. 근거로 이름을 댔던 MPL-2.0 두 건(`axe-core`, `lightningcss`)은
  **프로덕션 경로로 도달하지 않는다** — 프로덕션 트리의 MPL-2.0 은 0건이다.
  결론(MIT 로 두는 데 제약 없음)은 바뀌지 않지만 분모가 라벨과 달랐다.
- **이 집계는 win32-x64 설치 트리 기준**이다. `sharp`·`lightningcss` 는 플랫폼별
  바이너리 패키지를 쓰므로 리눅스에서 `npm ci` 하면 개수가 달라진다.

프로덕션 트리의 `@img/sharp-*` 두 건이 `Apache-2.0 AND LGPL-3.0-or-later` 다.
LGPL·MPL 이 이 저장소의 라이선스를 제약하지 않는다는 판단은 **등급 CLAIMED** 다 —
두 라이선스의 카피레프트 범위가 해당 저작물 자신에 한정된다는 통상적 해석에 따른 것이고,
법률 자문을 받은 것이 아니다. 상업적 재배포 전에는 확인이 필요하다.

`package.json` 의 `"private": true` 는 그대로 둔다 — 라이선스와 다른 축이고,
npm 레지스트리에 실수로 게시되는 것을 막는 장치다.

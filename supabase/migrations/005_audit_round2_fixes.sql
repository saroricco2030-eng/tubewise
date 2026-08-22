-- TubeWise 005 — 10-lane 전수검수 라운드 2 에서 확정된 결함 수정
--
-- 🔴 이 파일이 고치는 것의 절반은 **004 자신이 만든 것**이다. 그 사실을 감추지 않는다.
--
-- 이 파일은 여러 번 실행해도 안전하다. 004 와 달리 제약 추가 전에 데이터를 먼저 맞춘다.

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. 🔴 004 의 profiles 컬럼 권한 뒤집기를 되돌린다
-- ─────────────────────────────────────────────────────────────
-- 004 는 이렇게 했다:
--     GRANT SELECT ON profiles TO authenticated;
--     REVOKE SELECT (claude_api_key, youtube_api_key) ON profiles FROM authenticated;
--
-- PostgreSQL 에서 이 순서는 **동작하지 않는다.** 권한 검사는 테이블 ACL 을 먼저 보고,
-- 통과하면 컬럼 ACL 을 아예 보지 않는다. 테이블 권한을 컬럼 REVOKE 로 깎을 수 없다.
-- 등급 VERIFIED — PostgreSQL 공식 문서 REVOKE, Description 절:
--   "On the other hand, if a role has been granted privileges on a table, then revoking
--    the same privileges from individual columns will have no effect."
--   https://www.postgresql.org/docs/current/sql-revoke.html
--
-- 004 가 같은 트랜잭션에서 값을 NULL 로 만들었으므로 지금 새는 값은 없다. 새는 것은
-- **절차**다 — COMMENT 가 다음 사람에게 작동하지 않는 방법을 지시하고 있었다.
--
-- 002 의 순서(테이블 회수 → 컬럼 열거)로 돌아가되, 004 가 해결하려던 문제
-- ("새 컬럼을 GRANT 하는 걸 잊으면 앱이 죽는다")는 **컬럼을 빠짐없이 나열**하는 것으로 푼다.
-- 잊으면 앱이 죽는 쪽이, 잊으면 값이 새는 쪽보다 낫다 — 전자는 즉시 드러난다.
REVOKE SELECT ON profiles FROM anon, authenticated;
GRANT SELECT (
  id,
  preferred_language,
  daily_new_card_limit,
  leech_lapse_threshold,
  created_at,
  updated_at
) ON profiles TO authenticated;

-- 쓰기도 컬럼을 제한한다. 004 이전에는 테이블 단위 UPDATE 가 열려 있어
-- 클라이언트가 PostgREST 로 평문 키 컬럼을 **되쓸** 수 있었다.
REVOKE UPDATE ON profiles FROM anon, authenticated;
GRANT UPDATE (preferred_language, daily_new_card_limit, leech_lapse_threshold)
  ON profiles TO authenticated;

COMMENT ON TABLE profiles IS
  '사용자 설정. SELECT·UPDATE 는 컬럼 단위로만 허용된다(REVOKE 테이블 → GRANT 컬럼 순서여야 한다 — 반대로 하면 컬럼 회수가 무효다). 컬럼을 추가하면 이 마이그레이션과 같은 형태로 GRANT 를 명시해야 앱이 읽을 수 있다.';

-- ─────────────────────────────────────────────────────────────
-- 2. 🔴 004 의 ease_factor 제약이 첫 실행에서 전체 롤백될 수 있었다
-- ─────────────────────────────────────────────────────────────
-- float4 로 저장된 1.3 을 float8 로 넓히면 1.2999999523162841797 이 된다(Node 로 실측).
-- 004 는 타입을 바꾼 **직후** CHECK 을 걸었고, 기존 행 검증이 23514 로 실패하면
-- 004 전체가 롤백된다.
--
-- ⚠️ 등급 UNVERIFIED — **그 실패가 실제로 일어나는지는 확인하지 못했다.**
-- 002 의 인라인 CHECK(ease_factor >= 1.3)에서 타입 없는 리터럴이 float4 로 해석되면
-- 하한에 닿은 행 자체가 저장되지 않고, 그러면 아래 UPDATE 는 0행을 맞춘다.
-- PostgreSQL 인스턴스가 없어 어느 쪽인지 판정하지 못했다.
--
-- 그래도 순서는 이대로 둔다 — **어느 쪽이든 안전한 방향**이기 때문이다.
-- 데이터를 먼저 맞추고 제약을 거는 것은 실패 시나리오가 없으면 손해가 없고,
-- 있으면 마이그레이션 전체를 구한다.
--
-- 여기서는 순서를 바꾼다: **먼저 데이터를 맞추고 그 다음 제약을 건다.**
ALTER TABLE learning_cards DROP CONSTRAINT IF EXISTS learning_cards_ease_factor_check;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'learning_cards' AND column_name = 'ease_factor' AND data_type = 'real'
  ) THEN
    ALTER TABLE learning_cards ALTER COLUMN ease_factor TYPE DOUBLE PRECISION;
  END IF;
END $$;

-- float4 반올림으로 하한 아래로 내려간 값을 하한으로 끌어올린다.
-- 이건 데이터 손실이 아니다 — 원래 의도가 1.3 이었던 값이 표현 오차로 밀려난 것을 되돌린다.
UPDATE learning_cards SET ease_factor = 1.3 WHERE ease_factor < 1.3;

DO $$
BEGIN
  ALTER TABLE learning_cards ADD CONSTRAINT learning_cards_ease_factor_check
    CHECK (ease_factor >= 1.3);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'card_reviews' AND column_name = 'ease_before' AND data_type = 'real'
  ) THEN
    ALTER TABLE card_reviews ALTER COLUMN ease_before TYPE DOUBLE PRECISION;
    ALTER TABLE card_reviews ALTER COLUMN ease_after  TYPE DOUBLE PRECISION;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- 3. 채점 되돌리기가 repetitions 를 복원하지 못하던 문제
-- ─────────────────────────────────────────────────────────────
-- card_reviews 에 repetitions_before·lapses_before 가 없어서, 실패 채점(q<3)을 되돌릴 때
-- 이미 0 으로 리셋된 값을 그대로 되돌려 놓고 "복원했다" 고 답했다.
-- 12회 반복한 카드를 한 번 잘못 눌러 되돌리면 신규 카드가 됐다 —
-- undo 가 존재 이유(오조작 회복)와 반대로 동작했다.
ALTER TABLE card_reviews ADD COLUMN IF NOT EXISTS repetitions_before INTEGER;
ALTER TABLE card_reviews ADD COLUMN IF NOT EXISTS lapses_before INTEGER;
ALTER TABLE card_reviews ADD COLUMN IF NOT EXISTS suspended_before BOOLEAN;
ALTER TABLE card_reviews ADD COLUMN IF NOT EXISTS suspended_reason_before TEXT;

COMMENT ON COLUMN card_reviews.repetitions_before IS
  '채점 직전 값. NULL 이면 005 이전에 기록된 행이라 되돌리기가 정확하지 않다 — 그 사실을 응답이 말해야 한다.';

-- ─────────────────────────────────────────────────────────────
-- 4. 만기 복습 큐를 덮는 인덱스
-- ─────────────────────────────────────────────────────────────
-- 004 는 신규 큐(last_reviewed_at IS NULL)에만 부분 인덱스를 만들고 그 여집합인
-- 만기 큐를 그대로 뒀다. due_at 은 DEFAULT NOW() 라 복습한 적 없는 카드가 전부
-- due_at <= now 구간에 쌓이므로, 만기 조회가 그 카드들을 heap 에서 하나씩 버린 뒤에야
-- limit 를 채운다. 500편 추출 사용자에게 이 버려지는 행이 응답 시간의 지배항이다.
CREATE INDEX IF NOT EXISTS idx_learning_cards_due_queue
  ON learning_cards (user_id, due_at)
  WHERE suspended = FALSE AND last_reviewed_at IS NOT NULL;

-- 004 가 004:118 에서 만든 (job_id, status, created_at) 이 001 의 (job_id, status) 를
-- 완전히 흡수한다. 004 자신이 같은 논리로 다른 인덱스들을 지웠는데 이것만 남겼다.
DROP INDEX IF EXISTS idx_job_items_job_status;

-- 004 가 지운 FK 인덱스 둘을 되살린다.
-- "쓰는 SELECT 쿼리가 0건" 은 맞았지만, 그 컬럼들은 ON DELETE SET NULL 참조다 —
-- 부모(channels·playlists) 행이 지워질 때 Postgres 가 자식을 찾는 데 쓴다.
-- 계정 삭제는 그 CASCADE 를 한 트랜잭션에 돈다.
CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos (channel_id) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_videos_playlist ON videos (playlist_id) WHERE playlist_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_playlists_channel ON playlists (channel_id) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_job_items_video ON job_items (video_id) WHERE video_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_summaries_transcript ON summaries (transcript_id) WHERE transcript_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_learning_cards_video ON learning_cards (video_id) WHERE video_id IS NOT NULL;

-- ─────────────────────────────────────────────────────────────
-- 5. RPC 두 개를 고친다 — 004 의 집계가 일부 상태를 세지 않았다
-- ─────────────────────────────────────────────────────────────

-- ① learning_card_stats: 보류 총계를 사유 3종의 합으로 만들었는데,
--    003 의 CHECK 은 suspended_reason IS NULL 을 허용한다.
--    사유가 NULL 인 보류 카드는 큐에서는 빠지는데 어느 집계에도 안 잡혔다 —
--    사용자 눈에 완전히 사라지는 카드가 생긴다.
-- ② p_day_start 를 받아 "오늘 시작한 신규" 도 같은 왕복에서 센다(004 는 별도 쿼리였다).
DROP FUNCTION IF EXISTS public.learning_card_stats(TIMESTAMPTZ, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.learning_card_stats(
  p_now TIMESTAMPTZ,
  p_horizon TIMESTAMPTZ,
  p_day_start TIMESTAMPTZ
)
RETURNS TABLE (
  due_now BIGINT,
  new_available BIGINT,
  total BIGINT,
  due_next_horizon BIGINT,
  suspended_total BIGINT,
  suspended_evidence BIGINT,
  suspended_leech BIGINT,
  suspended_manual BIGINT,
  suspended_other BIGINT,
  new_started_today BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER          -- RLS 를 그대로 통과한다. 우회하지 않는다.
SET search_path = ''
AS $$
  SELECT
    count(*) FILTER (WHERE NOT suspended AND last_reviewed_at IS NOT NULL AND due_at <= p_now),
    count(*) FILTER (WHERE NOT suspended AND last_reviewed_at IS NULL),
    count(*),
    count(*) FILTER (WHERE NOT suspended AND due_at > p_now AND due_at <= p_horizon),
    -- 총계는 사유의 합이 아니라 suspended 그 자체를 센다.
    count(*) FILTER (WHERE suspended),
    count(*) FILTER (WHERE suspended AND suspended_reason = 'evidence_unverified'),
    count(*) FILTER (WHERE suspended AND suspended_reason = 'leech'),
    count(*) FILTER (WHERE suspended AND suspended_reason = 'manual'),
    count(*) FILTER (WHERE suspended AND suspended_reason IS NULL),
    count(*) FILTER (WHERE first_reviewed_at >= p_day_start)
  FROM public.learning_cards
  WHERE user_id = auth.uid();
$$;

-- job_item_stats: 상태가 5종인데 3종만 셌다.
-- 워커가 죽어 extracting·summarizing 에 남은 항목은 어느 카운트에도 안 잡혔고,
-- process 라우트는 pending 이 0 이면 작업을 "완료" 로 닫았다 —
-- processed + failed < total 인데 화면은 완료로 읽었다.
-- 🔴 `CREATE OR REPLACE` 로는 **반환 타입을 바꿀 수 없다.**
-- 004 는 이 함수를 5컬럼(completed·failed·pending·input_tokens·output_tokens)으로 만들었고
-- 여기서 7컬럼으로 바꾼다. DROP 없이 가면 42P13 (cannot change return type of existing
-- function) 이고, 이 파일은 BEGIN…COMMIT 단일 트랜잭션이라 **위쪽의 profiles 권한 수정까지
-- 통째로 롤백된다** — 이 마이그레이션에서 가장 중요한 부분이 조용히 사라진다.
--
-- 근거 VERIFIED — PostgreSQL 공식 문서 CREATE FUNCTION, Description 절:
--   "CREATE OR REPLACE FUNCTION will not let you change the return type of an existing
--    function. To do that, you must drop and recreate the function."
--   https://www.postgresql.org/docs/current/sql-createfunction.html
--
-- 인자 타입만으로 식별한다(인자 **이름**은 시그니처가 아니다). IF EXISTS 라 재실행에도 안전하다.
DROP FUNCTION IF EXISTS public.job_item_stats(UUID);

CREATE OR REPLACE FUNCTION public.job_item_stats(p_job_id UUID)
RETURNS TABLE (
  completed BIGINT,
  failed BIGINT,
  pending BIGINT,
  in_flight BIGINT,
  total BIGINT,
  input_tokens BIGINT,
  output_tokens BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    count(*) FILTER (WHERE status = 'completed'),
    count(*) FILTER (WHERE status = 'failed'),
    count(*) FILTER (WHERE status = 'pending'),
    count(*) FILTER (WHERE status IN ('extracting', 'summarizing')),
    count(*),
    COALESCE(sum(input_tokens), 0),
    COALESCE(sum(output_tokens), 0)
  FROM public.job_items
  WHERE job_id = p_job_id;
$$;

GRANT EXECUTE ON FUNCTION public.learning_card_stats(TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_item_stats(UUID) TO authenticated;

COMMIT;

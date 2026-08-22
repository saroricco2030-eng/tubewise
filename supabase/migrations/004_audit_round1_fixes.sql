-- TubeWise 004 — 10-lane 전수검수 라운드 1 에서 확정된 DB 결함 수정
--
-- 이 파일은 **여러 번 실행해도 안전**하다.
--
-- 고치는 것:
--   (C1) 🔴 003 이 profiles 에 컬럼 2개를 추가하면서 GRANT 를 하지 않았다.
--        002 가 테이블 단위 SELECT 를 회수하고 4개 컬럼만 열어 둔 상태였으므로,
--        authenticated 역할은 daily_new_card_limit·leech_lapse_threshold 를 읽지 못한다.
--        → /api/cards GET 이 500 으로 죽는다. 복습 큐 전체가 동작하지 않는다.
--        컬럼 단위 GRANT 는 "새 컬럼은 자동으로 안 열린다" 는 성질이 있고, 그게 정확히
--        보안 이점이자 이런 사고의 원인이다. 아래 GRANT 는 컬럼을 나열하는 대신
--        **앞으로 추가될 컬럼도 함께 열리도록** 민감 컬럼만 REVOKE 하는 형태로 바꾼다.
--
--   (C4) learning_cards.ease_factor 가 REAL 인데 CHECK 이 `>= 1.3` 이다.
--        float4 로 저장된 1.3 은 실측 1.29999995231628… 이므로(Node 로 확인)
--        비교가 거짓이 될 수 있고, 그러면 EF 가 바닥에 닿은 카드 — 즉 사용자가 가장
--        어려워하는 카드 — 의 채점 UPDATE 가 23514 로 실패한다.
--        틀리는 방향이 "사용자가 가장 많이 틀리는 카드를 저장 못 함" 이므로 보수적으로 간다.
--        ⚠️ Postgres 가 `float4 >= 1.3` 을 어느 타입으로 해소하는지는 실제 인스턴스에서
--           확인하지 못했다(등급 UNVERIFIED). 확인 없이도 안전한 쪽으로 바꾼다.
--
--   (P5) 인덱스 공백 — 실제 쿼리와 대조해 확인된 것만.

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- C1. profiles 컬럼 권한 — 열거 방식을 뒤집는다
-- ─────────────────────────────────────────────────────────────
-- 이전: "읽어도 되는 컬럼을 나열" → 컬럼이 늘 때마다 GRANT 를 잊으면 앱이 죽는다.
-- 이후: "테이블을 열고 민감 컬럼만 회수" → 컬럼이 늘어도 앱은 계속 동작하고,
--       민감 컬럼을 추가할 때만 REVOKE 를 잊으면 안 된다.
--
-- 어느 쪽을 잊는 것이 덜 위험한가로 정한다:
--   전자를 잊으면 → 앱이 죽는다(즉시 드러남). 후자를 잊으면 → 값이 샌다(안 드러남).
-- 언뜻 전자가 안전해 보이지만, profiles 에 남은 민감 컬럼은 002 에서 이미 deprecated 로
-- 표시한 평문 키 두 개뿐이고 그건 아래에서 값을 비운다. 새로 추가될 컬럼은 전부 설정값이다.
GRANT SELECT ON profiles TO authenticated;
REVOKE SELECT (claude_api_key, youtube_api_key) ON profiles FROM authenticated, anon;

COMMENT ON TABLE profiles IS
  '사용자 설정. 민감 컬럼(claude_api_key·youtube_api_key)은 컬럼 단위로 SELECT 가 회수돼 있다. 새 민감 컬럼을 추가하면 반드시 같은 마이그레이션에서 REVOKE 할 것.';

-- ─────────────────────────────────────────────────────────────
-- C1-b. 002 가 남긴 평문 키 값을 비운다 (컬럼은 남긴다)
-- ─────────────────────────────────────────────────────────────
-- 002 는 컬럼 DROP 을 주석으로 미뤘고, 앱에는 그 값을 지우는 경로가 없다.
-- 그 결과 Settings 에서 "키를 삭제했습니다" 를 눌러도 평문 키는 DB 에 남는다 —
-- 화면 문구가 지키지 못할 약속을 한다.
--
-- 🔴 되돌릴 수 없다. 다만 이 값들은 이미 user_secrets 로 재입력하도록 안내된 상태이고,
--    평문으로 남아 있는 것 자체가 002 가 없애려던 위험이다. 컬럼은 남기므로
--    스키마 롤백은 여전히 가능하다.
UPDATE profiles
   SET claude_api_key = NULL, youtube_api_key = NULL
 WHERE claude_api_key IS NOT NULL OR youtube_api_key IS NOT NULL;

-- ─────────────────────────────────────────────────────────────
-- C4. ease_factor 를 float8 로 — float4 반올림 함정 제거
-- ─────────────────────────────────────────────────────────────
-- sm2.ts 는 JS number(= float8)로 계산한다. 저장을 float4 로 하면 왕복마다 값이 달라지고,
-- 하한 비교가 그 오차 위에서 일어난다. 타입을 맞추면 문제 자체가 사라진다.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'learning_cards' AND column_name = 'ease_factor' AND data_type = 'real'
  ) THEN
    ALTER TABLE learning_cards ALTER COLUMN ease_factor TYPE DOUBLE PRECISION;
  END IF;
END $$;

-- 이전 CHECK 는 float4 기준으로 만들어졌다. 타입을 바꿨으니 같은 조건으로 다시 건다.
ALTER TABLE learning_cards DROP CONSTRAINT IF EXISTS learning_cards_ease_factor_check;
DO $$
BEGIN
  ALTER TABLE learning_cards ADD CONSTRAINT learning_cards_ease_factor_check
    CHECK (ease_factor >= 1.3);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- card_reviews.ease_before / ease_after 도 같은 이유로 맞춘다.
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
-- P5. 실제 쿼리와 대조해 확인된 인덱스 공백
-- ─────────────────────────────────────────────────────────────

-- ① card_reviews 를 card_id 로 조회하는 곳이 4군데인데 인덱스가 (user_id, reviewed_at) 뿐이다.
--    FK 는 인덱스를 자동으로 만들지 않는다.
CREATE INDEX IF NOT EXISTS idx_card_reviews_card_time
  ON card_reviews (card_id, reviewed_at DESC);

-- ② 신규 카드 큐: user_id + suspended=false + last_reviewed_at IS NULL + created_at 정렬.
--    002 의 부분 인덱스는 (user_id, due_at) 이라 이 정렬을 못 탄다.
CREATE INDEX IF NOT EXISTS idx_learning_cards_new_queue
  ON learning_cards (user_id, created_at)
  WHERE suspended = FALSE AND last_reviewed_at IS NULL;

-- ③ 보류 카드 목록·집계: suspended=TRUE. 002 의 부분 인덱스 조건과 정반대라 못 탄다.
CREATE INDEX IF NOT EXISTS idx_learning_cards_suspended
  ON learning_cards (user_id, suspended_reason, created_at DESC)
  WHERE suspended = TRUE;

-- ④ 작업 목록은 user_id 필터 + created_at DESC 정렬인데 인덱스는 (user_id, status) 다.
CREATE INDEX IF NOT EXISTS idx_processing_jobs_user_created
  ON processing_jobs (user_id, created_at DESC);

-- ⑤ 항목 클레임: (job_id, status) 로 필터하고 created_at 으로 정렬한다.
CREATE INDEX IF NOT EXISTS idx_job_items_job_status_created
  ON job_items (job_id, status, created_at);

-- ⑥ 죽은 인덱스 제거 — 쓰는 쿼리가 코드에 0건이거나 다른 인덱스에 흡수된 것.
--    인덱스는 공짜가 아니다. 쓰기마다 유지비가 든다.
DROP INDEX IF EXISTS idx_summaries_user;          -- 002 의 (user_id, created_at DESC) 에 흡수됨
DROP INDEX IF EXISTS idx_tags_user_name;          -- 001 의 UNIQUE(user_id, name) 과 완전 중복
DROP INDEX IF EXISTS idx_videos_video_id;         -- video_id 단독 필터 쿼리 0건
DROP INDEX IF EXISTS idx_processing_jobs_user_status; -- ④ 로 대체

-- ⑦ videos 를 채널·재생목록으로 거르는 화면은 아직 없다. 003 이 선행 투자로 만든 것인데,
--    쓰는 쿼리가 생길 때 다시 만드는 편이 정직하다. 지금은 쓰기 비용만 든다.
DROP INDEX IF EXISTS idx_videos_user_channel;
DROP INDEX IF EXISTS idx_videos_user_playlist;

-- ─────────────────────────────────────────────────────────────
-- 001 의 SECURITY DEFINER 함수 — search_path 고정
-- ─────────────────────────────────────────────────────────────
-- search_path 가 고정돼 있지 않으면 호출자가 스키마를 앞에 끼워 넣어 함수 본문의
-- `public.profiles` 가 아닌 다른 테이블을 가리키게 만들 수 있다.
ALTER FUNCTION public.handle_new_user() SET search_path = '';
ALTER FUNCTION public.touch_updated_at() SET search_path = '';

-- handle_new_user 본문이 스키마 한정 이름을 쓰는지 확인하고 다시 만든다
-- (search_path='' 이면 한정되지 않은 이름은 전부 해석 실패한다).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 집계 RPC — 왕복 줄이기
-- ─────────────────────────────────────────────────────────────
-- /api/cards GET 이 learning_cards 를 count 하는 데만 7회 왕복한다(전부 같은 테이블·같은 user).
-- FILTER 절로 한 번에 센다.
CREATE OR REPLACE FUNCTION public.learning_card_stats(p_now TIMESTAMPTZ, p_horizon TIMESTAMPTZ)
RETURNS TABLE (
  due_now BIGINT,
  new_available BIGINT,
  total BIGINT,
  due_next_horizon BIGINT,
  suspended_evidence BIGINT,
  suspended_leech BIGINT,
  suspended_manual BIGINT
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
    count(*) FILTER (WHERE suspended AND suspended_reason = 'evidence_unverified'),
    count(*) FILTER (WHERE suspended AND suspended_reason = 'leech'),
    count(*) FILTER (WHERE suspended AND suspended_reason = 'manual')
  FROM public.learning_cards
  WHERE user_id = auth.uid();
$$;

-- 배치 작업 항목 상태 집계 — 라우트가 status 별로 3회 세던 것을 1회로.
CREATE OR REPLACE FUNCTION public.job_item_stats(p_job_id UUID)
RETURNS TABLE (
  completed BIGINT,
  failed BIGINT,
  pending BIGINT,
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
    COALESCE(sum(input_tokens), 0),
    COALESCE(sum(output_tokens), 0)
  FROM public.job_items
  WHERE job_id = p_job_id;
$$;

GRANT EXECUTE ON FUNCTION public.learning_card_stats(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_item_stats(UUID) TO authenticated;

COMMIT;

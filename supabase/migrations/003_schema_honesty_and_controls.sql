-- TubeWise 003 — 스키마 정직성 · 학습 유입 제어 · 검색 인덱스
--
-- 001·002 이후 남아 있던 것:
--   (1) channels · playlists · tags · summary_tags 네 테이블이 만들어져 있고 아무도 쓰지 않는다.
--       "있는데 비어 있는 테이블" 은 다음 사람에게 "기능이 있는데 고장났다" 로 읽힌다.
--   (2) transcripts.word_count 에 문자 수가 들어간다. 컬럼명이 내용에 대해 거짓말한다.
--   (3) learning_cards.suspended 가 boolean 하나라 "왜 보류됐는지" 를 화면이 말할 수 없다.
--   (4) 신규 카드가 생성 즉시 만기다. 500편을 추출하면 수천 장이 한꺼번에 큐에 쏟아진다.
--       간격 반복에서 유입 제어는 스케줄러만큼 중요하다.
--   (5) 지식베이스 검색이 ILIKE '%…%' 인데 인덱스가 없어 항상 전체 스캔이다.
--   (6) 001 의 RLS 정책에 WITH CHECK 이 없다. Postgres 는 USING 을 대신 쓰므로 동작은 맞지만,
--       읽는 사람이 "쓰기도 막히는가" 를 추론해야 한다. 의도를 적어 둔다.
--
-- 이 파일은 **여러 번 실행해도 안전**하다. 모든 DDL 에 IF NOT EXISTS / DROP IF EXISTS 를 붙였다.

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. transcripts — 컬럼명이 내용과 일치하게
-- ─────────────────────────────────────────────────────────────
ALTER TABLE transcripts ADD COLUMN IF NOT EXISTS character_count INTEGER;

COMMENT ON COLUMN transcripts.word_count IS
  '공백으로 분리한 토큰 수. 한국어·중국어·일본어는 공백이 거의 없어 이 값이 분량을 대표하지 못한다 — 분량 판단에는 character_count 를 쓴다.';
COMMENT ON COLUMN transcripts.character_count IS
  '공백 정규화 후 문자 수. 언어와 무관하게 분량을 비교할 수 있는 값.';

-- ─────────────────────────────────────────────────────────────
-- 2. learning_cards — 보류 "사유"
-- ─────────────────────────────────────────────────────────────
-- suspended=true 만으로는 화면이 "근거를 못 찾아 뺐다" 와 "너무 자주 틀려 뺐다" 와
-- "사용자가 직접 뺐다" 를 구분할 수 없다. 사유가 다르면 복구 방법도 다르다.
ALTER TABLE learning_cards ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

DO $$
BEGIN
  ALTER TABLE learning_cards ADD CONSTRAINT learning_cards_suspended_reason_check
    CHECK (
      suspended_reason IS NULL
      OR suspended_reason IN ('evidence_unverified', 'leech', 'manual')
    );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 이미 보류돼 있는 카드는 전부 근거 미확인으로 들어온 것이다(002 시점에 그 경로뿐이었다).
UPDATE learning_cards
   SET suspended_reason = 'evidence_unverified'
 WHERE suspended = TRUE AND suspended_reason IS NULL;

-- "오늘 몇 장을 새로 시작했는가" 를 정확히 세기 위한 열.
-- card_reviews 에서 MIN(reviewed_at) 을 매번 구하면 그룹 집계가 필요하고,
-- interval_before=0 같은 간접 신호로 추론하면 실패 후 되돌아온 카드를 신규로 오인한다.
ALTER TABLE learning_cards ADD COLUMN IF NOT EXISTS first_reviewed_at TIMESTAMPTZ;

-- 이미 복습한 적 있는 카드는 최초 시각을 알 수 없으므로 마지막 시각으로 채운다.
-- 정확하지 않다는 것을 아는 채로 채우는 것이 NULL 로 두어 "오늘 새로 시작함"으로
-- 오인되게 두는 것보다 낫다 — 틀리는 방향을 보수적으로 잡는다.
UPDATE learning_cards
   SET first_reviewed_at = last_reviewed_at
 WHERE last_reviewed_at IS NOT NULL AND first_reviewed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_learning_cards_first_reviewed
  ON learning_cards (user_id, first_reviewed_at DESC);

-- ─────────────────────────────────────────────────────────────
-- 3. profiles — 학습 유입 제어
-- ─────────────────────────────────────────────────────────────
-- 🔴 아래 두 기본값은 **외부 표준이 아니라 제품 결정**이다. 인용할 문헌이 없다.
--    20 은 널리 쓰이는 간격 반복 앱들의 관행값이고, 8 은 "이 정도 틀렸으면 카드가 문제다" 의
--    실무 경계다. 사용자가 바꿀 수 있게 컬럼으로 둔 이유가 그것이다 — 상수로 박으면
--    누군가 이 값을 근거 있는 임계치로 오해한다.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS daily_new_card_limit INTEGER NOT NULL DEFAULT 20;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS leech_lapse_threshold INTEGER NOT NULL DEFAULT 8;

DO $$
BEGIN
  ALTER TABLE profiles ADD CONSTRAINT profiles_daily_new_card_limit_check
    CHECK (daily_new_card_limit BETWEEN 0 AND 200);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE profiles ADD CONSTRAINT profiles_leech_lapse_threshold_check
    CHECK (leech_lapse_threshold BETWEEN 2 AND 50);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN profiles.daily_new_card_limit IS
  '하루에 큐에 새로 투입할 신규 카드 수 상한. 제품 결정값 — 표준 근거 없음.';
COMMENT ON COLUMN profiles.leech_lapse_threshold IS
  '이 횟수 이상 실패하면 카드를 자동 보류한다. 제품 결정값 — 표준 근거 없음.';

-- profiles.updated_at 은 001 이후 한 번도 갱신되지 않았다. DB 가 책임지게 한다.
DROP TRIGGER IF EXISTS profiles_touch_updated_at ON profiles;
CREATE TRIGGER profiles_touch_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 4. job_items — 실제 토큰 사용량
-- ─────────────────────────────────────────────────────────────
-- 배치 작업의 비용을 metadata JSONB 에 누적하면 읽고-더하고-쓰는 사이에 경합이 난다.
-- 항목별로 적어두고 합계는 SUM 으로 구한다 — 경합이 없고, 어느 영상이 비쌌는지도 남는다.
ALTER TABLE job_items ADD COLUMN IF NOT EXISTS input_tokens INTEGER;
ALTER TABLE job_items ADD COLUMN IF NOT EXISTS output_tokens INTEGER;

COMMENT ON COLUMN job_items.input_tokens IS
  'Anthropic API 가 보고한 실측값. 추정치가 아니다.';

-- ─────────────────────────────────────────────────────────────
-- 5. 검색 인덱스 — ILIKE '%…%' 는 B-tree 를 타지 못한다
-- ─────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_summaries_title_trgm
  ON summaries USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_summaries_summary_trgm
  ON summaries USING gin (summary gin_trgm_ops);

-- ─────────────────────────────────────────────────────────────
-- 6. 죽어 있던 테이블에 필요한 인덱스
-- ─────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_summary_tags_tag ON summary_tags (tag_id);
CREATE INDEX IF NOT EXISTS idx_videos_user_channel ON videos (user_id, channel_id);
CREATE INDEX IF NOT EXISTS idx_videos_user_playlist ON videos (user_id, playlist_id);
CREATE INDEX IF NOT EXISTS idx_tags_user_name ON tags (user_id, name);

-- ─────────────────────────────────────────────────────────────
-- 7. RLS — WITH CHECK 을 명시한다
-- ─────────────────────────────────────────────────────────────
-- 동작은 바뀌지 않는다. Postgres 는 WITH CHECK 이 없으면 USING 을 그대로 쓴다.
-- 바뀌는 것은 **읽는 사람이 추론하지 않아도 된다**는 점이다. 001 의 정책 여덟 개를
-- 같은 조건으로 다시 선언한다.
DROP POLICY IF EXISTS "Users can manage own profile" ON profiles;
CREATE POLICY "Users can manage own profile" ON profiles
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can manage own channels" ON channels;
CREATE POLICY "Users can manage own channels" ON channels
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own playlists" ON playlists;
CREATE POLICY "Users can manage own playlists" ON playlists
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own videos" ON videos;
CREATE POLICY "Users can manage own videos" ON videos
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own summaries" ON summaries;
CREATE POLICY "Users can manage own summaries" ON summaries
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own tags" ON tags;
CREATE POLICY "Users can manage own tags" ON tags
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own jobs" ON processing_jobs;
CREATE POLICY "Users can manage own jobs" ON processing_jobs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own transcripts" ON transcripts;
CREATE POLICY "Users can manage own transcripts" ON transcripts
  FOR ALL
  USING (EXISTS (SELECT 1 FROM videos v WHERE v.id = transcripts.video_id AND v.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM videos v WHERE v.id = transcripts.video_id AND v.user_id = auth.uid()));

DROP POLICY IF EXISTS "Users can manage own summary_tags" ON summary_tags;
CREATE POLICY "Users can manage own summary_tags" ON summary_tags
  FOR ALL
  USING (EXISTS (SELECT 1 FROM summaries s WHERE s.id = summary_tags.summary_id AND s.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM summaries s WHERE s.id = summary_tags.summary_id AND s.user_id = auth.uid()));

DROP POLICY IF EXISTS "Users can manage own job items" ON job_items;
CREATE POLICY "Users can manage own job items" ON job_items
  FOR ALL
  USING (EXISTS (SELECT 1 FROM processing_jobs j WHERE j.id = job_items.job_id AND j.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM processing_jobs j WHERE j.id = job_items.job_id AND j.user_id = auth.uid()));

COMMIT;

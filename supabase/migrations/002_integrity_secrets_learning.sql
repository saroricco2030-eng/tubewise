-- TubeWise 002 — 무결성 복구 · 시크릿 격리 · 회상 연습 레이어
--
-- 001 이후 발견된 것:
--   (1) summaries 에 UNIQUE(video_id, user_id) 가 없는데 코드가 그 조합으로 upsert 한다.
--       Postgres 42P10 으로 실패하며, 지금까지 요약이 한 건도 저장되지 않았다.
--   (2) profiles 가 사용자 API 키를 평문으로 들고 있고, RLS 상 본인 브라우저가 그대로 읽는다.
--   (3) 요약만으로는 학습이 일어나지 않는다 — 회상 연습·간격 반복 저장소가 없다.
--
-- 이 마이그레이션은 데이터를 지우지 않는다. 평문 키 컬럼은 남겨두되 클라이언트가
-- 읽지 못하게 권한만 회수한다. 실제 DROP 은 파일 맨 아래에 주석으로 분리해 두었다.

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. summaries — upsert 대상 제약 복구
-- ─────────────────────────────────────────────────────────────

-- 제약을 걸기 전에 (video_id, user_id) 중복을 먼저 없앤다.
-- 같은 조합이 여러 건이면 가장 최근 것만 남긴다. 남기는 기준을 명시하지 않으면
-- 어느 행이 사라졌는지 나중에 설명할 수 없다.
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY video_id, user_id
           ORDER BY updated_at DESC, created_at DESC, id
         ) AS rn
  FROM summaries
)
DELETE FROM summaries s
USING ranked r
WHERE s.id = r.id AND r.rn > 1;

ALTER TABLE summaries
  ADD CONSTRAINT summaries_video_user_unique UNIQUE (video_id, user_id);

-- summaries.updated_at 이 코드에서 한 번도 갱신되지 않아 위 ORDER BY 가 무의미해질 수 있다.
-- 트리거로 DB 가 책임지게 한다.
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER summaries_touch_updated_at
  BEFORE UPDATE ON summaries
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER job_items_touch_updated_at
  BEFORE UPDATE ON job_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 2. user_secrets — 사용자 API 키를 암호문으로 격리
-- ─────────────────────────────────────────────────────────────
-- 암호화는 앱(AES-256-GCM, 서버 전용 API_KEY_ENCRYPTION_KEY)에서 한다.
-- DB 는 암호문만 본다. 브라우저는 암호문조차 읽지 못한다(컬럼 단위 권한 회수).

CREATE TABLE user_secrets (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,

  -- AES-256-GCM 봉투. 형식은 lib/crypto/secret-box.ts 가 소유한다.
  anthropic_key_ciphertext TEXT,
  youtube_key_ciphertext   TEXT,

  -- 화면에 보여줄 힌트. 키 자체를 되돌려주지 않기 위해 존재한다.
  anthropic_key_hint TEXT,
  youtube_key_hint   TEXT,
  anthropic_key_set_at TIMESTAMPTZ,
  youtube_key_set_at   TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE user_secrets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own secrets" ON user_secrets
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER user_secrets_touch_updated_at
  BEFORE UPDATE ON user_secrets
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 컬럼 단위 권한: 암호문 컬럼은 anon/authenticated 역할이 SELECT 하지 못한다.
-- RLS 는 "어느 행" 을 정하고, 이 GRANT 는 "어느 열" 을 정한다. 둘은 다른 축이다.
REVOKE SELECT ON user_secrets FROM anon, authenticated;
GRANT SELECT (
  user_id,
  anthropic_key_hint, youtube_key_hint,
  anthropic_key_set_at, youtube_key_set_at,
  created_at, updated_at
) ON user_secrets TO authenticated;
GRANT INSERT, UPDATE, DELETE ON user_secrets TO authenticated;

-- 기존 평문 키: 클라이언트 읽기만 즉시 차단한다. 값은 남긴다(2단계에서 사용자가 결정).
REVOKE SELECT ON profiles FROM anon, authenticated;
GRANT SELECT (id, preferred_language, created_at, updated_at) ON profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON profiles TO authenticated;

COMMENT ON COLUMN profiles.claude_api_key IS
  'DEPRECATED (002). 평문 저장. user_secrets.anthropic_key_ciphertext 로 대체됨. 재입력 후 DROP 예정.';
COMMENT ON COLUMN profiles.youtube_api_key IS
  'DEPRECATED (002). 평문 저장. user_secrets.youtube_key_ciphertext 로 대체됨. 재입력 후 DROP 예정.';

-- ─────────────────────────────────────────────────────────────
-- 3. learning_cards / card_reviews — 회상 연습 + 간격 반복
-- ─────────────────────────────────────────────────────────────
-- 스케줄러는 SuperMemo SM-2 (super-memory.com/english/ol/sm2.htm, VERIFIED 2026-08-22).
-- ease_factor / interval_days / repetitions 세 컬럼이 SM-2 의 상태 전부다.
-- 컬럼명을 알고리즘 용어 그대로 둔 것은 의도적이다 — 논문과 코드가 같은 단어를 쓴다.

CREATE TABLE learning_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  summary_id UUID NOT NULL REFERENCES summaries(id) ON DELETE CASCADE,
  video_id UUID REFERENCES videos(id) ON DELETE SET NULL,

  question TEXT NOT NULL,
  answer TEXT NOT NULL,

  -- 근거 앵커. 자막 원문 인용과 그 지점의 초 단위 오프셋.
  -- 카드가 틀렸는지 사용자가 직접 확인할 수 있어야 한다 — LLM 요약의 유일한 방어선이다.
  source_quote TEXT,
  source_start_seconds INTEGER CHECK (source_start_seconds IS NULL OR source_start_seconds >= 0),

  -- Bloom 인지 수준. 'remember' 만 대량 생성되는 것을 막기 위해 저장한다.
  bloom_level TEXT NOT NULL DEFAULT 'remember'
    CHECK (bloom_level IN ('remember', 'understand', 'apply', 'analyze')),

  -- SM-2 상태
  ease_factor REAL NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3),
  interval_days INTEGER NOT NULL DEFAULT 0 CHECK (interval_days >= 0),
  repetitions INTEGER NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
  lapses INTEGER NOT NULL DEFAULT 0 CHECK (lapses >= 0),

  due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_reviewed_at TIMESTAMPTZ,
  suspended BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- 같은 요약에서 같은 질문이 두 번 생성되는 것을 DB 가 막는다.
  UNIQUE (summary_id, question)
);

-- 복습 로그. 스케줄러를 나중에 교체(예: FSRS)하려면 원본 평점 이력이 있어야 한다.
-- 로그 없이 알고리즘을 바꾸면 기존 카드는 전부 새 카드로 리셋된다.
CREATE TABLE card_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES learning_cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,

  -- SM-2 quality response q ∈ 0..5
  quality SMALLINT NOT NULL CHECK (quality BETWEEN 0 AND 5),

  elapsed_days INTEGER,
  interval_before INTEGER NOT NULL,
  interval_after INTEGER NOT NULL,
  ease_before REAL NOT NULL,
  ease_after REAL NOT NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE learning_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own cards" ON learning_cards
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can manage own card reviews" ON card_reviews
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER learning_cards_touch_updated_at
  BEFORE UPDATE ON learning_cards
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 복습 큐의 유일한 접근 경로: user_id + 만기 시각.
CREATE INDEX idx_learning_cards_due
  ON learning_cards (user_id, due_at)
  WHERE suspended = FALSE;
CREATE INDEX idx_learning_cards_summary ON learning_cards (summary_id);
CREATE INDEX idx_card_reviews_user_time ON card_reviews (user_id, reviewed_at DESC);

-- 001 에 없던 인덱스. 지식베이스 목록이 created_at DESC 로만 정렬되는데
-- 인덱스는 user_id 와 created_at 이 따로 있어 매번 정렬이 다시 일어난다.
CREATE INDEX idx_summaries_user_created ON summaries (user_id, created_at DESC);
DROP INDEX IF EXISTS idx_summaries_created;

COMMIT;

-- ─────────────────────────────────────────────────────────────
-- 4. [수동 · 되돌릴 수 없음] 평문 키 컬럼 제거
-- ─────────────────────────────────────────────────────────────
-- 아래는 자동 실행하지 않는다. 실행하면 기존에 저장된 평문 API 키가 영구히 사라진다.
-- 순서:
--   ① 모든 사용자가 Settings 에서 키를 다시 저장해 user_secrets 로 옮겼는지 확인
--      SELECT count(*) FROM profiles WHERE claude_api_key IS NOT NULL OR youtube_api_key IS NOT NULL;
--   ② 위 개수가 0 이거나, 남은 값을 버려도 되는 것이 확인되면 아래를 실행
--   ③ 실행 후에는 되돌릴 수 없다 — 사용자는 콘솔에서 키를 재발급해야 한다
--
-- ALTER TABLE profiles DROP COLUMN claude_api_key;
-- ALTER TABLE profiles DROP COLUMN youtube_api_key;

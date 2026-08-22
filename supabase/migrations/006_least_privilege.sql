-- ═══════════════════════════════════════════════════════════════════════════
-- 006 — 쓰이지 않는 쓰기 권한 회수 (최소 권한)
--
-- 푸시 전 감사(2026-08-22)에서 나온 것. 유출이 일어나고 있던 것은 아니고,
-- **아무도 쓰지 않는 권한이 열려 있던 것**이다. 노출면은 쓰이지 않아도 노출면이다.
--
-- 여러 번 실행해도 안전하다 — REVOKE 는 멱등이다.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. user_secrets — 쓰기는 전부 service_role 경유다
-- ─────────────────────────────────────────────────────────────
-- 002 는 SELECT 를 컬럼 단위로 잠갔지만 INSERT·UPDATE·DELETE 는 테이블 전체로
-- authenticated 에 열어 두었다. 그런데 이 테이블을 쓰는 코드는 하나뿐이고
-- (`src/lib/secrets/store.ts`) 그 파일은 전부 `createAdminClient()`(service_role)를 쓴다.
--
-- 즉 이 GRANT 는 앱이 쓰지 않는다. 남겨두면 로그인한 사용자가 PostgREST 로 직접
-- 자기 행의 암호문 컬럼과 힌트를 덮어쓰거나 지울 수 있다. RLS 가 **어느 행**인지는
-- 막지만 **어느 열**인지는 막지 않는다 — 힌트를 거짓으로 바꿔 "어느 키가 저장돼
-- 있는지" 화면 표시를 속이거나, 자기 키를 조용히 못 쓰게 만들 수 있다.
--
-- 🔴 순서 주의 — 테이블 권한이 남아 있으면 컬럼 REVOKE 는 무효다.
--   등급 VERIFIED — PostgreSQL 공식 문서 REVOKE, Description 절:
--   "On the other hand, if a role has been granted privileges on a table, then revoking
--    the same privileges from individual columns will have no effect."
--   https://www.postgresql.org/docs/current/sql-revoke.html
--   여기서는 컬럼 GRANT 를 새로 주지 않고 테이블 권한만 회수하므로 순서 함정은 없다.
REVOKE INSERT, UPDATE, DELETE ON user_secrets FROM anon, authenticated;

COMMENT ON TABLE user_secrets IS
  '암호화된 사용자 API 키. 읽기는 비암호문 컬럼만 컬럼 단위로 허용되고, 쓰기는 service_role 전용이다(006). 앱에서 이 테이블에 접근하는 코드는 lib/secrets/store.ts 하나뿐이며 전부 createAdminClient 를 쓴다.';

-- ─────────────────────────────────────────────────────────────
-- 2. profiles — 행 생성은 트리거가, 삭제는 auth 카스케이드가 한다
-- ─────────────────────────────────────────────────────────────
-- 005 가 SELECT·UPDATE 를 컬럼 단위로 좁혔지만 INSERT·DELETE 는 테이블 전체로
-- 남아 있었다. 앱에는 profiles 를 INSERT 하거나 DELETE 하는 코드가 없다:
--   · 행 생성 — `handle_new_user()` 트리거(SECURITY DEFINER)가 가입 시 만든다.
--   · 행 삭제 — 계정 삭제는 `auth.admin.deleteUser` 이고 FK 카스케이드로 지워진다.
--
-- 열어 두면 사용자가 자기 프로필 행을 지워 설정을 잃거나, 중복 행을 넣으려 시도해
-- 제약 위반 오류를 만들 수 있다. 얻는 것이 없다.
REVOKE INSERT, DELETE ON profiles FROM anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. 확인용 질의 (실행 후 직접 돌려 볼 것)
-- ─────────────────────────────────────────────────────────────
-- 아래를 돌리면 authenticated 가 두 테이블에 대해 실제로 가진 권한이 나온다.
-- user_secrets 는 SELECT(일부 컬럼)만, profiles 는 SELECT·UPDATE(일부 컬럼)만이어야 한다.
--
--   SELECT table_name, privilege_type, string_agg(column_name, ', ' ORDER BY column_name)
--     FROM information_schema.column_privileges
--    WHERE grantee = 'authenticated' AND table_name IN ('user_secrets', 'profiles')
--    GROUP BY table_name, privilege_type
--    ORDER BY table_name, privilege_type;
--
-- 🔴 "오류가 없었다" 는 성공했다는 뜻이 아니다. 위 질의로 실제 상태를 확인한다.

COMMIT;

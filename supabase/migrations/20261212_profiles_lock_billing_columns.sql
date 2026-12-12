-- ============================================================
-- Security audit 2026-12-12, finding F-01:
-- signed-in users could rewrite their own plan and billing data.
--
-- Before: policy profiles_own_data was FOR ALL USING (id = auth.uid()) with
-- no WITH CHECK, and anon/authenticated kept Supabase's default full table
-- privileges. Any signed-in user could send
--   PATCH /rest/v1/profiles?id=eq.<own id>  {"plan":"team","plan_status":"active"}
-- with the public anon key and their own session. src/lib/feature-gate.ts
-- trusts profiles.plan, so that unlocked paid features without paying.
--
-- After:
--   * authenticated users can SELECT their own row, and UPDATE only
--     last_seen_at on it (written by src/proxy.ts, src/lib/tracking.ts and
--     src/lib/analytics/track.ts with the user's session);
--   * anon has no access to profiles;
--   * plan, plan_status, trial_ends_at, payment_issue, paddle_* and every
--     other column are written only by the service role (Paddle webhook,
--     crons, /api/billing/change-plan through createAdminClient).
-- Rows are created by the signup trigger, which runs as the table owner,
-- not by clients, so no INSERT policy or grant is needed.
--
-- RLS limits which ROWS a user reaches; the column grant limits which
-- COLUMNS they can write. Idempotent: safe to run more than once.
-- ============================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Drop EVERY policy on the table, not only profiles_own_data. The table was
-- created in Studio, so it may carry policies that are not in these
-- migrations, and permissive policies combine with OR: a leftover one such as
-- the Supabase template's "Public profiles are viewable by everyone" would
-- widen access again. The app never reads another user's profile (no
-- embedded profiles selects), and the service role bypasses RLS.
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'profiles'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', p.policyname);
  END LOOP;
END $$;

CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY profiles_update_own_last_seen ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (last_seen_at) ON TABLE public.profiles TO authenticated;

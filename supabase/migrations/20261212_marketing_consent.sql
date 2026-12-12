-- ============================================================
-- Marketing email consent (opt-in), stored as an append-only log.
--
-- The privacy policy says marketing emails need opt-in consent, but signup
-- never asked for it, so no user has given it. Each row is one decision
-- with its date, where it was made and the policy version it refers to.
-- The latest row per user is the current state; withdrawing consent adds a
-- row with granted = false, so the history is kept as proof.
--
-- Written by the user's own session (RLS: only their own rows, insert only;
-- created_at is set by the database, not the client). Read for mailing
-- lists with the service role through marketing_consent_current.
-- Idempotent: safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.marketing_consents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  granted boolean NOT NULL,
  source text NOT NULL CHECK (source IN ('signup_form', 'prompt', 'settings')),
  policy_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS marketing_consents_user_created_idx
  ON public.marketing_consents (user_id, created_at DESC);

ALTER TABLE public.marketing_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_consents_select_own ON public.marketing_consents;
CREATE POLICY marketing_consents_select_own ON public.marketing_consents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS marketing_consents_insert_own ON public.marketing_consents;
CREATE POLICY marketing_consents_insert_own ON public.marketing_consents
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- No UPDATE or DELETE for users: the log is append-only.
REVOKE ALL ON TABLE public.marketing_consents FROM anon, authenticated;
GRANT SELECT ON TABLE public.marketing_consents TO authenticated;
GRANT INSERT (user_id, granted, source, policy_version)
  ON TABLE public.marketing_consents TO authenticated;

-- Current decision per user, with the email, for building a mailing list:
--   SELECT email FROM public.marketing_consent_current WHERE granted;
-- Only the service role and the SQL Editor can read it.
CREATE OR REPLACE VIEW public.marketing_consent_current
  WITH (security_invoker = true) AS
SELECT DISTINCT ON (c.user_id)
  c.user_id,
  u.email,
  c.granted,
  c.source,
  c.policy_version,
  c.created_at AS decided_at
FROM public.marketing_consents c
JOIN auth.users u ON u.id = c.user_id
ORDER BY c.user_id, c.created_at DESC;

REVOKE ALL ON TABLE public.marketing_consent_current FROM anon, authenticated;

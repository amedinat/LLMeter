-- ============================================================
-- Check for security finding F-01 (profiles billing columns).
-- Paste into the Supabase SQL Editor and run. Nothing is saved:
-- the block ALWAYS ends with an error on purpose, which rolls back
-- every change. Read the error message: it is the result.
--
-- Run it BEFORE applying 20261212_profiles_lock_billing_columns.sql
-- to confirm the issue (expect "VULNERABLE"), and AFTER to confirm
-- the fix (expect "OK" on both lines).
-- ============================================================
DO $$
DECLARE
  uid uuid := (SELECT id FROM public.profiles LIMIT 1);
  result text := '';
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'CHECK NOT RUN: public.profiles has no rows';
  END IF;

  -- Act as that user, the way PostgREST does for a signed-in request.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1. Can the user write their own plan? (sets it to its current value)
  BEGIN
    UPDATE public.profiles SET plan = plan WHERE id = uid;
    IF FOUND THEN
      result := result || 'VULNERABLE: a user can change their own plan. ';
    ELSE
      result := result || 'UNCLEAR: the plan update matched no row. ';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    result := result || 'OK: plan is not writable by the user. ';
  END;

  -- 2. last_seen_at must stay writable (used for activity tracking).
  BEGIN
    UPDATE public.profiles SET last_seen_at = last_seen_at WHERE id = uid;
    IF FOUND THEN
      result := result || 'OK: last_seen_at still writable.';
    ELSE
      result := result || 'PROBLEM: last_seen_at update matched no row.';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    result := result || 'PROBLEM: last_seen_at is not writable (activity tracking will fail).';
  END;

  RAISE EXCEPTION 'CHECK RESULT (nothing was saved): %', result;
END $$;

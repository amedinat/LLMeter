import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Marketing email consent (opt-in). Stored as an append-only log in
 * `marketing_consents`: the latest row per user is the current decision.
 * See supabase/migrations/20261212_marketing_consent.sql.
 */

/** Bump when the consent wording or the privacy policy's marketing section changes. */
export const MARKETING_CONSENT_VERSION = '2026-12-12';

/** Short-lived cookie set by the login form when the box is ticked. */
export const MARKETING_CONSENT_COOKIE = 'llm_mkt_consent';

export type MarketingConsentSource = 'signup_form' | 'prompt' | 'settings';

export interface MarketingConsentState {
  granted: boolean;
  changedAt: string;
}

/**
 * Latest decision for the user.
 * - `null`: never asked (no row yet).
 * - `undefined`: could not be read, e.g. the migration is not applied yet.
 *   Callers must treat this as "unknown" and not prompt the user.
 */
export async function getMarketingConsent(
  supabase: SupabaseClient,
  userId: string,
): Promise<MarketingConsentState | null | undefined> {
  const { data, error } = await supabase
    .from('marketing_consents')
    .select('granted, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return undefined;
  if (!data) return null;
  return { granted: data.granted, changedAt: data.created_at };
}

/** Append one decision. The database sets the timestamp. */
export async function recordMarketingConsent(
  supabase: SupabaseClient,
  userId: string,
  granted: boolean,
  source: MarketingConsentSource,
): Promise<boolean> {
  const { error } = await supabase.from('marketing_consents').insert({
    user_id: userId,
    granted,
    source,
    policy_version: MARKETING_CONSENT_VERSION,
  });

  if (error) {
    console.error('[marketing-consent] Failed to record consent:', error.message);
    return false;
  }
  return true;
}

interface FormConsentUser {
  id: string;
  user_metadata?: Record<string, unknown> | null;
}

/**
 * Apply the choice made on the login / signup form once a session exists.
 *
 * - Box ticked on this device (cookie or password sign-in): record "granted"
 *   unless it already is.
 * - Account created from the form: its signup metadata carries the choice
 *   (ticked or not), which also works when the magic link is opened on
 *   another device. Recorded only if nothing was recorded yet, so a later
 *   withdrawal in Settings is never overwritten.
 */
export async function applyFormConsent(
  supabase: SupabaseClient,
  user: FormConsentUser,
  { tickedOnThisDevice }: { tickedOnThisDevice: boolean },
): Promise<void> {
  const fromSignup = user.user_metadata?.marketing_consent;
  if (!tickedOnThisDevice && typeof fromSignup !== 'boolean') return;

  const current = await getMarketingConsent(supabase, user.id);
  if (current === undefined) return; // table not readable: do nothing

  if (tickedOnThisDevice) {
    if (current?.granted !== true) {
      await recordMarketingConsent(supabase, user.id, true, 'signup_form');
    }
    return;
  }

  if (current === null && typeof fromSignup === 'boolean') {
    await recordMarketingConsent(supabase, user.id, fromSignup, 'signup_form');
  }
}

'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { recordMarketingConsent } from '@/lib/marketing-consent';

const CONSENT_LIMIT = { limit: 10, windowMs: 60_000 };

export interface SetMarketingConsentResult {
  ok: boolean;
  error?: string;
}

/**
 * Record the signed-in user's marketing email choice from the in-app prompt
 * or from Settings. Withdrawing adds a new row; nothing is deleted.
 */
export async function setMarketingConsent(
  granted: boolean,
  source: 'prompt' | 'settings',
): Promise<SetMarketingConsentResult> {
  if (typeof granted !== 'boolean' || (source !== 'prompt' && source !== 'settings')) {
    return { ok: false, error: 'Invalid request' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: 'Unauthorized' };
  }

  const rl = await checkRateLimit(`marketing-consent:${user.id}`, CONSENT_LIMIT);
  if (!rl.success) {
    return { ok: false, error: 'Too many requests. Please try again in a minute.' };
  }

  const saved = await recordMarketingConsent(supabase, user.id, granted, source);
  if (!saved) {
    return { ok: false, error: 'Could not save your preference. Please try again.' };
  }

  revalidatePath('/settings');
  return { ok: true };
}

'use server';

import { createClient } from '@/lib/supabase/server';
import { checkRateLimit, MAGIC_LINK_LIMIT } from '@/lib/rate-limit';
import {
  applyFormConsent,
  MARKETING_CONSENT_COOKIE,
  MARKETING_CONSENT_VERSION,
} from '@/lib/marketing-consent';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * Detect the origin URL dynamically from request headers.
 * Works on Vercel (x-forwarded-host) and locally (host).
 */
async function getOrigin(): Promise<string> {
  const hdrs = await headers();
  const host =
    hdrs.get('x-forwarded-host') ||
    hdrs.get('host') ||
    'localhost:3000';
  const proto = hdrs.get('x-forwarded-proto') || 'http';
  return `${proto}://${host}`;
}

/**
 * Extract client IP from request headers for rate limiting.
 */
async function getClientIP(): Promise<string> {
  const hdrs = await headers();
  return (
    hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    hdrs.get('x-real-ip') ||
    'unknown'
  );
}

const VALID_PLANS = ['pro', 'team'] as const;
type ValidPlan = typeof VALID_PLANS[number];

function parsePlan(raw: FormDataEntryValue | null): ValidPlan | undefined {
  if (VALID_PLANS.includes(raw as ValidPlan)) return raw as ValidPlan;
  return undefined;
}

/** Optional marketing opt-in checkbox (unticked by default). */
function parseMarketingConsent(formData: FormData): boolean {
  return formData.get('marketing_consent') === 'yes';
}

/** Signup metadata: stored on the new account, read by /auth/callback. */
function marketingSignupData(consent: boolean) {
  return { marketing_consent: consent, marketing_consent_version: MARKETING_CONSENT_VERSION };
}

/**
 * Remember a ticked box on this device until the magic link is opened, so
 * existing accounts can opt in from the login form too (signup metadata only
 * applies to new accounts).
 */
async function rememberTickedConsent(consent: boolean): Promise<void> {
  if (!consent) return;
  const cookieStore = await cookies();
  cookieStore.set(MARKETING_CONSENT_COOKIE, '1', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60,
    path: '/',
  });
}

export async function loginWithMagicLink(formData: FormData): Promise<void> {
  const email = (formData.get('email') as string)?.trim().toLowerCase();
  const plan = parsePlan(formData.get('plan'));
  const marketingConsent = parseMarketingConsent(formData);

  if (!email) {
    redirect('/login?error=Email is required');
  }

  // Rate limit by IP and email (US-11.3)
  const ip = await getClientIP();
  const ipCheck = await checkRateLimit(`magic-link:ip:${ip}`, MAGIC_LINK_LIMIT);
  const emailCheck = await checkRateLimit(`magic-link:email:${email}`, MAGIC_LINK_LIMIT);

  if (!ipCheck.success || !emailCheck.success) {
    redirect('/login?error=Too many requests. Please try again later.');
  }

  const origin = await getOrigin();
  const supabase = await createClient();

  const nextPath = plan ? `/pricing?plan=${plan}` : '/dashboard';
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      data: marketingSignupData(marketingConsent),
    },
  });

  if (error) {
    redirect(`/login?error=${encodeURIComponent(error.message)}`);
  }

  await rememberTickedConsent(marketingConsent);

  const planParam = plan ? `&plan=${plan}` : '';
  redirect(`/login?message=Check your email for a magic link${planParam}`);
}

/** Rate limit config for password login/signup: 10 requests per 15 minutes */
const AUTH_PASSWORD_LIMIT = {
  limit: 10,
  windowMs: 15 * 60 * 1000,
};

export async function loginWithPassword(formData: FormData): Promise<void> {
  const email = (formData.get('email') as string)?.trim().toLowerCase();
  const password = formData.get('password') as string;
  const plan = parsePlan(formData.get('plan'));
  const marketingConsent = parseMarketingConsent(formData);

  if (!email || !password) {
    redirect('/login?error=Email and password are required&tab=password');
  }

  // Rate limit by IP
  const ip = await getClientIP();
  const ipCheck = await checkRateLimit(`auth-password:ip:${ip}`, AUTH_PASSWORD_LIMIT);
  if (!ipCheck.success) {
    redirect('/login?error=Too many requests. Please try again later.&tab=password');
  }

  const supabase = await createClient();

  const { data: signInData, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    const planParam = plan ? `&plan=${plan}` : '';
    redirect(`/login?error=${encodeURIComponent(error.message)}&tab=password${planParam}`);
  }

  if (marketingConsent && signInData?.user) {
    // Best-effort: never block sign-in on the consent write.
    try {
      await applyFormConsent(supabase, signInData.user, { tickedOnThisDevice: true });
    } catch (err) {
      console.error('[login] Failed to record marketing consent:', err);
    }
  }

  redirect(plan ? `/pricing?plan=${plan}` : '/dashboard');
}

export async function signUpWithPassword(formData: FormData): Promise<void> {
  const email = (formData.get('email') as string)?.trim().toLowerCase();
  const password = formData.get('password') as string;
  const plan = parsePlan(formData.get('plan'));
  const marketingConsent = parseMarketingConsent(formData);

  if (!email || !password) {
    redirect('/login?error=Email and password are required&tab=password');
  }

  if (password.length < 8) {
    redirect('/login?error=Password must be at least 8 characters&tab=password');
  }

  // Rate limit by IP
  const ip = await getClientIP();
  const ipCheck = await checkRateLimit(`auth-signup:ip:${ip}`, AUTH_PASSWORD_LIMIT);
  if (!ipCheck.success) {
    redirect('/login?error=Too many requests. Please try again later.&tab=password');
  }

  const origin = await getOrigin();
  const supabase = await createClient();

  const nextPath = plan ? `/pricing?plan=${plan}` : '/dashboard';
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      data: marketingSignupData(marketingConsent),
    },
  });

  if (error) {
    const planParam = plan ? `&plan=${plan}` : '';
    redirect(`/login?error=${encodeURIComponent(error.message)}&tab=password${planParam}`);
  }

  await rememberTickedConsent(marketingConsent);

  const planParam = plan ? `&plan=${plan}` : '';
  redirect(`/login?message=Check your email to confirm your account&tab=password${planParam}`);
}

export async function loginWithGoogle(): Promise<void> {
  const origin = await getOrigin();
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    redirect(`/login?error=${encodeURIComponent(error.message)}`);
  }

  if (data.url) {
    redirect(data.url);
  }
}

export async function logout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

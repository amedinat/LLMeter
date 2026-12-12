import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getPaymentProvider } from '@/lib/payments';
import { verifyCsrfHeader, csrfForbiddenResponse } from '@/lib/security';
import { checkRateLimit } from '@/lib/rate-limit';
import type { Plan } from '@/types';

const ALLOWED_TARGET_PLANS: Plan[] = ['pro', 'team'];
const CHANGE_PLAN_LIMIT = { limit: 3, windowMs: 60_000 };

export async function POST(req: NextRequest) {
  if (!verifyCsrfHeader(req)) {
    return csrfForbiddenResponse();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rl = await checkRateLimit(`change-plan:${user.id}`, CHANGE_PLAN_LIMIT);
  if (!rl.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  let body: { plan?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const targetPlan = body.plan;

  if (!targetPlan || !ALLOWED_TARGET_PLANS.includes(targetPlan as Plan)) {
    return NextResponse.json({ error: 'Invalid target plan' }, { status: 400 });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('plan, paddle_subscription_id, paddle_customer_id')
    .eq('id', user.id)
    .single();

  if (!profile?.paddle_subscription_id) {
    return NextResponse.json(
      { error: 'No active subscription. Use checkout to subscribe.' },
      { status: 400 },
    );
  }

  if (profile.plan === targetPlan) {
    return NextResponse.json(
      { error: 'Already on this plan' },
      { status: 400 },
    );
  }

  try {
    const provider = getPaymentProvider();
    const result = await provider.changePlan({
      subscriptionId: profile.paddle_subscription_id,
      currentPlan: profile.plan,
      targetPlan,
    });

    // The webhook (subscription.updated) will update the profile,
    // but we also update immediately for responsiveness.
    // Billing columns are not writable by the user's own session (RLS +
    // column grants, migration 20261212_profiles_lock_billing_columns), so this
    // write runs server-side with the service role, after Paddle confirmed it.
    try {
      const { error: updateError } = await createAdminClient()
        .from('profiles')
        .update({
          plan: targetPlan,
          plan_status: 'active',
        })
        .eq('id', user.id);
      if (updateError) {
        console.error('Plan change: immediate profile update failed:', updateError.message);
      }
    } catch (updateErr) {
      // Non-fatal: the subscription.updated webhook will sync the profile.
      console.error('Plan change: immediate profile update failed:', updateErr);
    }

    return NextResponse.json({
      success: result.success,
      plan: result.plan,
      status: result.status,
    });
  } catch (err) {
    console.error('Plan change error:', err);
    return NextResponse.json({ error: 'Failed to change plan' }, { status: 500 });
  }
}

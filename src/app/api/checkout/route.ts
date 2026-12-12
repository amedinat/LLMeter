import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getPaymentProvider } from '@/lib/payments';
import { verifyCsrfHeader, csrfForbiddenResponse } from '@/lib/security';
import { checkRateLimit } from '@/lib/rate-limit';

/**
 * POST /api/checkout
 *
 * Paddle uses a client-side overlay checkout, so this endpoint returns the
 * configuration needed for the frontend to open the Paddle.js overlay
 * (price ID, customer email, custom data for webhook correlation).
 */
const CHECKOUT_LIMIT = { limit: 5, windowMs: 60_000 };
const PADDLE_PRICE_ID = /^pri_[a-z0-9]+$/;

export async function POST(req: NextRequest) {
  if (!verifyCsrfHeader(req)) {
    return csrfForbiddenResponse();
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rl = await checkRateLimit(`checkout:${user.id}`, CHECKOUT_LIMIT);
  if (!rl.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  let body: { plan?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const { plan } = body;

  if (!plan) {
    return NextResponse.json({ error: 'Plan is required' }, { status: 400 });
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('paddle_customer_id')
      .eq('id', user.id)
      .single();

    const provider = getPaymentProvider();
    const checkout = await provider.createCheckoutSession({
      userId: user.id,
      email: user.email!,
      plan,
      existingCustomerId: profile?.paddle_customer_id ?? null,
      returnUrl: '',
    });

    // Paddle Billing price IDs always start with `pri_`. A product ID
    // (`pro_...`) or an empty env var makes Paddle.js fail with
    // "price_ids could not be found" inside the overlay — surface it here
    // as a server misconfiguration instead.
    if (!checkout.priceId || !PADDLE_PRICE_ID.test(checkout.priceId)) {
      console.error(
        `Checkout misconfigured: plan "${plan}" resolved to an invalid Paddle price ID. ` +
          'Set NEXT_PUBLIC_PADDLE_PRO_PRICE_ID / NEXT_PUBLIC_PADDLE_TEAM_PRICE_ID to pri_... values.',
      );
      return NextResponse.json({ error: 'Checkout unavailable' }, { status: 503 });
    }

    return NextResponse.json({
      priceId: checkout.priceId,
      customerEmail: checkout.customerEmail,
      customData: checkout.customData,
      trialDays: checkout.trialDays,
    });
  } catch (err) {
    console.error('Checkout error:', err);
    return NextResponse.json({ error: 'Invalid plan' }, { status: 400 });
  }
}

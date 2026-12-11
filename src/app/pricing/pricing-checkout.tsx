'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { getPaddleInstance } from '@/lib/payments-client';
import { createClient } from '@/lib/supabase/client';
import { apiFetch } from '@/lib/api-client';

const CHECKOUT_ERROR =
  'Checkout could not be opened. Please try again or contact hello@llmeter.org.';

interface PricingCheckoutProps {
  planId: string;
  cta: string;
  ctaVariant: 'default' | 'outline';
  autoTrigger?: boolean;
}

export function PricingCheckout({ planId, cta, ctaVariant, autoTrigger }: PricingCheckoutProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCheckout = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Unauthenticated users must sign in first so the Paddle subscription
      // carries their user_id in customData — the webhook uses this to apply
      // the plan update to the correct Supabase profile.
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        window.location.href = `/login?plan=${encodeURIComponent(planId)}`;
        return;
      }

      const res = await apiFetch('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({ plan: planId }),
      });
      if (res.status === 401) {
        window.location.href = `/login?plan=${encodeURIComponent(planId)}`;
        return;
      }
      if (!res.ok) {
        setError(
          res.status === 429
            ? 'Too many attempts. Please wait a minute and try again.'
            : CHECKOUT_ERROR,
        );
        return;
      }
      const data = await res.json();
      if (!data?.priceId) {
        setError(CHECKOUT_ERROR);
        return;
      }

      const paddle = await getPaddleInstance();
      if (!paddle) {
        setError(CHECKOUT_ERROR);
        return;
      }
      paddle.Checkout.open({
        items: [{ priceId: data.priceId, quantity: 1 }],
        ...(data.customerEmail ? { customer: { email: data.customerEmail } } : {}),
        ...(data.customData ? { customData: data.customData } : {}),
        settings: {
          successUrl: `${window.location.origin}/dashboard?checkout=success`,
        },
      });
    } catch (err) {
      console.error('Checkout failed to open:', err);
      setError(CHECKOUT_ERROR);
    } finally {
      setLoading(false);
    }
  }, [planId]);

  useEffect(() => {
    if (autoTrigger) openCheckout();
  }, [autoTrigger, openCheckout]);

  return (
    <div className="w-full">
      <Button
        variant={ctaVariant}
        className="w-full"
        onClick={openCheckout}
        disabled={loading}
      >
        {loading ? 'Loading...' : cta}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

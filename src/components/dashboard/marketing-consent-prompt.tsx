'use client';

import { useState, useTransition } from 'react';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { setMarketingConsent } from '@/features/auth/actions/marketing-consent';

/**
 * One-time question for users who were never asked (accounts created before
 * the signup checkbox existed). Either answer is recorded, so it never shows
 * again; the choice can be changed later in Settings.
 */
export function MarketingConsentPrompt() {
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();

  if (hidden) return null;

  const choose = (granted: boolean) => {
    startTransition(async () => {
      const res = await setMarketingConsent(granted, 'prompt');
      if (res.ok) {
        setHidden(true);
        toast.success(
          granted
            ? 'Thanks! You can change this anytime in Settings.'
            : 'Got it. We will not send you marketing emails.',
        );
      } else {
        toast.error(res.error ?? 'Could not save your preference.');
      }
    });
  };

  return (
    <section
      aria-label="Email preferences"
      className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <Mail className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-sm">
          <span className="font-medium">Want product updates by email?</span>{' '}
          <span className="text-muted-foreground">
            Occasional emails about new LLMeter features and offers from other Simplifai
            tools. Optional, and you can change it anytime in Settings.
          </span>
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => choose(false)}>
          No thanks
        </Button>
        <Button size="sm" disabled={pending} onClick={() => choose(true)}>
          Yes, email me
        </Button>
      </div>
    </section>
  );
}

'use client';

import { useState, useTransition } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { setMarketingConsent } from '@/features/auth/actions/marketing-consent';

export function EmailPreferencesSection({
  initialGranted,
  changedAt,
}: {
  initialGranted: boolean;
  changedAt: string | null;
}) {
  const [granted, setGranted] = useState(initialGranted);
  const [lastChanged, setLastChanged] = useState(changedAt);
  const [pending, startTransition] = useTransition();

  const onChange = (next: boolean) => {
    setGranted(next);
    startTransition(async () => {
      const res = await setMarketingConsent(next, 'settings');
      if (res.ok) {
        setLastChanged(new Date().toISOString());
        toast.success(next ? 'Subscribed to product updates.' : 'Unsubscribed from marketing emails.');
      } else {
        setGranted(!next);
        toast.error(res.error ?? 'Could not save your preference.');
      }
    });
  };

  return (
    <Card id="email-preferences">
      <CardHeader>
        <CardTitle>Email preferences</CardTitle>
        <CardDescription>
          Account, billing and alert emails are always sent. Marketing emails are optional.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <div className="space-y-1">
            <Label htmlFor="marketing-consent-switch">Product updates and offers</Label>
            <p className="text-xs text-muted-foreground">
              Occasional emails about new LLMeter features and offers from other Simplifai tools.
              {lastChanged ? ` Last changed ${format(new Date(lastChanged), 'MMMM d, yyyy')}.` : ''}
            </p>
          </div>
          <Switch
            id="marketing-consent-switch"
            checked={granted}
            disabled={pending}
            onCheckedChange={onChange}
            aria-label="Receive product updates and offers by email"
          />
        </div>
      </CardContent>
    </Card>
  );
}

import Link from 'next/link';

/**
 * Optional, unticked-by-default marketing opt-in for the login / signup forms.
 * Submitted as `marketing_consent=yes` only when ticked.
 */
export function MarketingConsentField({ id }: { id: string }) {
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        name="marketing_consent"
        type="checkbox"
        value="yes"
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary"
      />
      <label htmlFor={id} className="cursor-pointer text-xs leading-snug text-muted-foreground">
        Email me product updates and occasional offers from LLMeter and other Simplifai
        tools. Optional, and you can unsubscribe anytime. See our{' '}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
          Privacy Policy
        </Link>
        .
      </label>
    </div>
  );
}

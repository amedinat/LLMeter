/**
 * Content-Security-Policy for all LLMeter routes.
 *
 * Paddle.js (overlay checkout) needs, besides its script:
 *  - its stylesheet from cdn.paddle.com (overlay positioning/loader),
 *  - Paddle Retain (public.profitwell.com), which Paddle.js injects automatically
 *    in production and which reports to *.profitwell.com,
 *  - sandbox-* hosts when NEXT_PUBLIC_PADDLE_ENVIRONMENT=sandbox.
 * Blocking these produced CSP console errors on /pricing during checkout.
 *
 * @module lib/csp
 */
export const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    "'unsafe-inline'",
    'https://cdn.paddle.com',
    'https://sandbox-cdn.paddle.com',
    'https://public.profitwell.com',
  ],
  'style-src': [
    "'self'",
    "'unsafe-inline'",
    'https://cdn.paddle.com',
    'https://sandbox-cdn.paddle.com',
  ],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'"],
  'connect-src': [
    "'self'",
    'https://*.supabase.co',
    'https://*.vercel.app',
    'https://*.paddle.com',
    'https://*.profitwell.com',
  ],
  'frame-src': ["'self'", 'https://*.paddle.com'],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
};

export function buildCsp(directives: Record<string, string[]> = CSP_DIRECTIVES): string {
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

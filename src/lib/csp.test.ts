import { describe, it, expect } from 'vitest';
import { buildCsp, CSP_DIRECTIVES } from './csp';

const directive = (csp: string, name: string) =>
  csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

describe('buildCsp', () => {
  const csp = buildCsp();

  it('allows the Paddle.js overlay stylesheet', () => {
    expect(directive(csp, 'style-src')).toContain('https://cdn.paddle.com');
  });

  it('allows Paddle.js and the Paddle Retain (profitwell) script', () => {
    const scripts = directive(csp, 'script-src');
    expect(scripts).toContain('https://cdn.paddle.com');
    expect(scripts).toContain('https://public.profitwell.com');
  });

  it('allows Paddle checkout iframes and API calls', () => {
    expect(directive(csp, 'frame-src')).toContain('https://*.paddle.com');
    expect(directive(csp, 'connect-src')).toContain('https://*.paddle.com');
  });

  it('keeps clickjacking and base-uri protections', () => {
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(csp, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(csp, 'default-src')).toBe("default-src 'self'");
  });

  it('serializes every directive exactly once', () => {
    expect(csp.split('; ')).toHaveLength(Object.keys(CSP_DIRECTIVES).length);
  });
});

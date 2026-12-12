import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetUser = vi.fn();
const client = { auth: { getUser: mockGetUser } };
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => client),
}));

const mockCheckRateLimit = vi.fn();
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

const mockRecord = vi.fn();
vi.mock('@/lib/marketing-consent', () => ({
  recordMarketingConsent: (...args: unknown[]) => mockRecord(...args),
}));

const mockRevalidatePath = vi.fn();
vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

import { setMarketingConsent } from './marketing-consent';

describe('setMarketingConsent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockCheckRateLimit.mockResolvedValue({ success: true });
    mockRecord.mockResolvedValue(true);
  });

  it('rejects an invalid source', async () => {
    const res = await setMarketingConsent(true, 'signup_form' as unknown as 'prompt');
    expect(res).toEqual({ ok: false, error: 'Invalid request' });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('rejects a non-boolean choice', async () => {
    const res = await setMarketingConsent('yes' as unknown as boolean, 'settings');
    expect(res.ok).toBe(false);
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('requires a signed-in user', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const res = await setMarketingConsent(true, 'prompt');
    expect(res).toEqual({ ok: false, error: 'Unauthorized' });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('is rate limited per user', async () => {
    mockCheckRateLimit.mockResolvedValue({ success: false });
    const res = await setMarketingConsent(true, 'prompt');
    expect(res.ok).toBe(false);
    expect(mockCheckRateLimit).toHaveBeenCalledWith('marketing-consent:user-1', expect.any(Object));
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('records a withdrawal from Settings for the signed-in user only', async () => {
    const res = await setMarketingConsent(false, 'settings');
    expect(res).toEqual({ ok: true });
    expect(mockRecord).toHaveBeenCalledWith(client, 'user-1', false, 'settings');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/settings');
  });

  it('reports a failed write', async () => {
    mockRecord.mockResolvedValue(false);
    const res = await setMarketingConsent(true, 'prompt');
    expect(res.ok).toBe(false);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

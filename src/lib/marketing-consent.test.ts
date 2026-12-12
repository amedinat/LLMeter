import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyFormConsent,
  getMarketingConsent,
  MARKETING_CONSENT_VERSION,
  recordMarketingConsent,
} from './marketing-consent';

function makeSupabase(opts: {
  latest?: { granted: boolean; created_at: string } | null;
  selectError?: { message: string } | null;
  insertError?: { message: string } | null;
} = {}) {
  const insert = vi.fn().mockResolvedValue({ error: opts.insertError ?? null });
  const maybeSingle = vi
    .fn()
    .mockResolvedValue({ data: opts.latest ?? null, error: opts.selectError ?? null });
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle,
  };
  const from = vi.fn(() => ({ ...query, insert }));
  return { client: { from } as unknown as SupabaseClient, from, insert, query };
}

const USER = { id: 'user-1' };

describe('getMarketingConsent', () => {
  it('returns null when the user was never asked', async () => {
    const { client } = makeSupabase({ latest: null });
    await expect(getMarketingConsent(client, 'user-1')).resolves.toBeNull();
  });

  it('returns the latest decision', async () => {
    const { client, from, query } = makeSupabase({
      latest: { granted: true, created_at: '2026-12-12T10:00:00Z' },
    });
    await expect(getMarketingConsent(client, 'user-1')).resolves.toEqual({
      granted: true,
      changedAt: '2026-12-12T10:00:00Z',
    });
    expect(from).toHaveBeenCalledWith('marketing_consents');
    expect(query.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
  });

  it('returns undefined when the table cannot be read (migration not applied)', async () => {
    const { client } = makeSupabase({ selectError: { message: 'relation does not exist' } });
    await expect(getMarketingConsent(client, 'user-1')).resolves.toBeUndefined();
  });
});

describe('recordMarketingConsent', () => {
  it('inserts the decision with the policy version (timestamp set by the database)', async () => {
    const { client, insert } = makeSupabase();
    await expect(recordMarketingConsent(client, 'user-1', false, 'settings')).resolves.toBe(true);
    expect(insert).toHaveBeenCalledWith({
      user_id: 'user-1',
      granted: false,
      source: 'settings',
      policy_version: MARKETING_CONSENT_VERSION,
    });
    expect(insert.mock.calls[0][0]).not.toHaveProperty('created_at');
  });

  it('returns false when the insert fails', async () => {
    const { client } = makeSupabase({ insertError: { message: 'denied' } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(recordMarketingConsent(client, 'user-1', true, 'prompt')).resolves.toBe(false);
    spy.mockRestore();
  });
});

describe('applyFormConsent', () => {
  it('box ticked on this device and never asked: records granted', async () => {
    const { client, insert } = makeSupabase({ latest: null });
    await applyFormConsent(client, USER, { tickedOnThisDevice: true });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ granted: true, source: 'signup_form' }),
    );
  });

  it('box ticked but already granted: records nothing', async () => {
    const { client, insert } = makeSupabase({
      latest: { granted: true, created_at: '2026-12-01T00:00:00Z' },
    });
    await applyFormConsent(client, USER, { tickedOnThisDevice: true });
    expect(insert).not.toHaveBeenCalled();
  });

  it('box ticked after an earlier withdrawal: records granted again', async () => {
    const { client, insert } = makeSupabase({
      latest: { granted: false, created_at: '2026-12-01T00:00:00Z' },
    });
    await applyFormConsent(client, USER, { tickedOnThisDevice: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ granted: true }));
  });

  it('new account that left the box unticked: records the refusal once', async () => {
    const { client, insert } = makeSupabase({ latest: null });
    await applyFormConsent(
      client,
      { ...USER, user_metadata: { marketing_consent: false } },
      { tickedOnThisDevice: false },
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ granted: false, source: 'signup_form' }),
    );
  });

  it('signup metadata never overrides a later decision (e.g. withdrawal in Settings)', async () => {
    const { client, insert } = makeSupabase({
      latest: { granted: false, created_at: '2026-12-05T00:00:00Z' },
    });
    await applyFormConsent(
      client,
      { ...USER, user_metadata: { marketing_consent: true } },
      { tickedOnThisDevice: false },
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it('existing account without a form choice: does not query or record', async () => {
    const { client, from } = makeSupabase();
    await applyFormConsent(client, { ...USER, user_metadata: {} }, { tickedOnThisDevice: false });
    expect(from).not.toHaveBeenCalled();
  });

  it('consent table not readable: records nothing', async () => {
    const { client, insert } = makeSupabase({ selectError: { message: 'missing' } });
    await applyFormConsent(client, USER, { tickedOnThisDevice: true });
    expect(insert).not.toHaveBeenCalled();
  });
});

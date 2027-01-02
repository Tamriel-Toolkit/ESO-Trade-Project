import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch, fetchMarketListings } from '../api/api';

afterEach(() => vi.unstubAllGlobals());

it('distinguishes API errors from a successful empty listing response', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ total: 0, listings: [] }) });
  vi.stubGlobal('fetch', fetch);
  expect(await fetchMarketListings()).toMatchObject({ error: expect.any(String) });
  expect(await fetchMarketListings()).toEqual({ total: 0, listings: [] });
});

it('says what to do when the connection is lost, in our words and not the browser\'s', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(apiFetch('/api/builds')).rejects.toThrow('Check your connection and try again.');
  const cancelled = new DOMException('Aborted', 'AbortError');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(cancelled));
  await expect(apiFetch('/api/builds')).rejects.toBe(cancelled);
});

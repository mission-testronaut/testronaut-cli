import { describe, expect, it, vi } from 'vitest';

import { requestHumanizedTrajectory } from '../../tools/humanizedPointer.js';

describe('requestHumanizedTrajectory', () => {
  it('authenticates and returns a validated trajectory', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        endpoint: { x: 30, y: 40 },
        points: [{ x: 1, y: 2, t: 0 }, { x: 30, y: 40, t: 250 }],
      }),
    });
    const result = await requestHumanizedTrajectory({
      start: { x: 1, y: 2 },
      target: { x: 20, y: 30, width: 40, height: 20 },
      seed: 'test',
      apiBase: 'https://example.test/',
      sessionToken: 'secret',
      fetchImpl,
    });

    expect(result.endpoint).toEqual({ x: 30, y: 40 });
    expect(fetchImpl).toHaveBeenCalledWith('https://example.test/api/pointer/trajectory', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
    }));
  });

  it('surfaces paid-plan errors without exposing the token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 402,
      json: async () => ({ error: 'Humanized pointer movement requires an active paid subscription' }),
    });
    await expect(requestHumanizedTrajectory({
      start: { x: 0, y: 0 },
      target: { x: 1, y: 1, width: 10, height: 10 },
      sessionToken: 'top-secret',
      fetchImpl,
    })).rejects.toThrow('active paid subscription');
  });
});

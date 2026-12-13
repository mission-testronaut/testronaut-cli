import { describe, expect, it, vi } from 'vitest';
import { ManagedHumanControl, createManagedHumanControl } from '../../core/managedHumanControl.js';

function setup(initial = 'pause_requested') {
  let session = { runId: 'synthetic', organizationId: 'tenant-a', state: initial, revision: 0, expiresAt: new Date(Date.now() + 60_000).toISOString(), interventions: [] };
  const events = [];
  const control = new ManagedHumanControl({ appUrl: 'https://app.test', secret: 'service-secret', runId: 'synthetic', organizationId: 'tenant-a',
    inspect: async () => { events.push('inspect'); }, sleep: async () => { events.push('waiting'); },
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      events.push(body.action);
      if (body.action === 'acknowledge') session = { ...session, state: 'paused', revision: 1 };
      else if (body.action === 'request') session = { ...session, state: 'pause_requested', revision: session.revision + 1 };
      else if (body.action === 'resumed') { expect(body.reinspected).toBe(true); session = { ...session, state: 'running', revision: session.revision + 1 }; }
      return new Response(JSON.stringify({ session }));
    },
  });
  return { control, events, set: value => { session = { ...session, ...value }; } };
}
describe('managed worker checkpoints', () => {
  it('remains paused across disconnect and re-inspects before acknowledging handback', async () => {
    const { control, events, set } = setup();
    let waits = 0;
    control.sleep = async () => {
      waits++;
      if (waits === 1) set({ state: 'human_control', controllerId: 'alice', revision: 2 });
      // A disconnected viewer sends no event. Keep waiting through several polls.
      if (waits === 4) set({ state: 'resuming', controllerId: null, revision: 3, interventions: [{ actorUserId: 'alice', outcome: 'returned' }] });
    };
    expect(await control.checkpoint()).toEqual({ resumed: true });
    expect(waits).toBe(4);
    expect(events.indexOf('inspect')).toBeLessThan(events.indexOf('resumed'));
    expect(control.history).toHaveLength(1);
  });
  it('supports an agent-requested checkpoint', async () => {
    const { control, events, set } = setup('running');
    control.sleep = async () => set({ state: 'resuming', revision: 3, interventions: [{ outcome: 'returned' }] });
    await control.checkpoint({ reason: 'Synthetic human checkpoint' });
    expect(events.slice(0, 3)).toEqual(['poll', 'request', 'acknowledge']);
  });
  it('fails closed when authority disappears or an abandoned session expires', async () => {
    const { control, set } = setup();
    control.sleep = async () => set({ state: 'expired' });
    await expect(control.checkpoint()).rejects.toMatchObject({ humanAction: { resumable: false } });
    control.fetchImpl = vi.fn().mockRejectedValue(new Error('Offline'));
    await expect(control.checkpoint()).rejects.toMatchObject({ humanAction: { resumable: false } });
  });
  it('requires the isolated loopback endpoint and rejects local interaction mode', () => {
    expect(() => createManagedHumanControl({ remoteEndpoint: 'https://customer-browser.test', env: { TESTRONAUT_MANAGED_TAKEOVER: '1' } })).toThrow('isolated');
    expect(createManagedHumanControl({ env: {} })).toBeNull();
  });
});

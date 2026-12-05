import { describe, it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { LocalHumanControl, HumanControlStopped, createLocalHumanControl } from '../../core/localHumanControl.js';

function control(timeoutSeconds = 1) {
  const input = new PassThrough();
  const output = new PassThrough();
  let log = '';
  output.on('data', data => { log += data; });
  const controller = new LocalHumanControl({ input, output, timeoutSeconds });
  controller.start();
  return { controller, input, output, log: () => log };
}

describe('local human control', () => {
  it('acknowledges at a safe boundary and requires explicit handback', async () => {
    const { controller, input, log } = control();
    input.write('pause\nresume\n');
    expect(controller.state).toBe('pause_requested');
    expect(log()).not.toContain('Agent paused');
    const waiting = controller.checkpoint();
    expect(controller.state).toBe('paused');
    let resolved = false;
    waiting.then(() => { resolved = true; });
    input.write('challenge completed\n');
    await Promise.resolve();
    expect(resolved).toBe(false);
    input.write('resume\n');
    await expect(waiting).resolves.toEqual({ resumed: true });
    expect(controller.history[0]).toMatchObject({ outcome: 'returned', category: 'other' });
    controller.close();
    expect(input.listenerCount('data')).toBe(0);
  });

  it('prioritizes cancellation received immediately after handback', async () => {
    const { controller, input } = control();
    const waiting = controller.checkpoint({ category: 'verification', reason: 'Fixture' });
    input.write('resume\ncancel\n');
    await expect(waiting).rejects.toBeInstanceOf(HumanControlStopped);
    expect(controller.state).toBe('cancelled');
    expect(controller.history[0].outcome).toBe('cancelled');
    controller.close();
  });

  it.each(['cancel', 'eof'])('stops on %s without resuming', async action => {
    const { controller, input } = control();
    const waiting = controller.checkpoint({ category: 'captcha', reason: 'Synthetic checkpoint' });
    const rejected = expect(waiting).rejects.toBeInstanceOf(HumanControlStopped);
    if (action === 'cancel') input.write('cancel\n');
    else input.end();
    await rejected;
    expect(controller.history[0].outcome).toBe('cancelled');
    controller.close();
  });

  it('expires with an incomplete result and records duration', async () => {
    vi.useFakeTimers();
    const { controller } = control(2);
    try {
      const waiting = controller.checkpoint({ category: 'authentication', reason: 'Sign in' });
      const rejected = expect(waiting).rejects.toMatchObject({ humanAction: { resume: { available: false } } });
      await vi.advanceTimersByTimeAsync(2000);
      await rejected;
      expect(controller.history[0]).toMatchObject({ outcome: 'timed_out', durationMs: 2000 });
    } finally { controller.close(); vi.useRealTimers(); }
  });

  it('releases terminal input to code prompts and restores commands afterward', async () => {
    const { controller, input } = control();
    await controller.withTextInput(async () => {
      input.emit('data', Buffer.from('cancel\n'));
      expect(controller.state).toBe('running');
    });
    input.write('pause\n');
    expect(controller.state).toBe('pause_requested');
    controller.close();
  });

  it('rejects unavailable modes before browser launch', () => {
    const env = { TESTRONAUT_HUMAN_INTERACTION: '1' };
    const tty = { isTTY: true };
    for (const options of [{ headed: false }, { headed: true, remoteEndpoint: 'ws://remote' }, { headed: true, input: {} }]) {
      expect(() => createLocalHumanControl({ env, input: tty, output: tty, ...options })).toThrow(/requires a local headed browser/);
    }
    expect(() => new LocalHumanControl({ timeoutSeconds: NaN })).toThrow(/positive/);
  });
});

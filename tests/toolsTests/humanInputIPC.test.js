import { EventEmitter } from 'node:events';
import { fork } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { questionWithIPC } from '../../tools/humanInput.js';

function transport() {
  return Object.assign(new EventEmitter(), { connected: true, send: vi.fn() });
}

it('accepts only the matching request and acknowledges after validation', async () => {
  const host = transport();
  const waiting = questionWithIPC('Choose', { transport: host, validate: value => { if (value !== '1') throw new Error('invalid'); return value; } });
  const { requestId } = host.send.mock.calls[0][0];
  host.emit('message', { type: 'testronaut:human_input_response', requestId: 'stale', value: '1' });
  expect(host.send).toHaveBeenCalledTimes(1);
  host.emit('message', { type: 'testronaut:human_input_response', requestId, value: 'bad' });
  await expect(waiting).rejects.toThrow('invalid');
  expect(host.send.mock.calls[1][0]).toEqual({ type: 'testronaut:human_input_closed', requestId, accepted: false });
  expect(host.listenerCount('message')).toBe(0);
});

it('closes expired and disconnected requests', async () => {
  const host = transport();
  await expect(questionWithIPC('Choose', { transport: host, timeoutMs: 5 })).rejects.toThrow('timed out');
  expect(host.send.mock.calls[1][0].accepted).toBe(false);
  const waiting = questionWithIPC('Choose', { transport: host });
  host.connected = false;
  host.emit('disconnect');
  await expect(waiting).rejects.toThrow('disconnected');
  expect(host.listenerCount('message')).toBe(0);
});

it('acknowledges browser takeover and return while a real child is waiting for input', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'testronaut-input-'));
  const file = join(directory, 'control.json');
  await writeFile(file, JSON.stringify({ state: 'running' }));
  const script = `import { requestHumanInput } from ${JSON.stringify(new URL('../../tools/humanInput.js', import.meta.url).href)};
    const result = await requestHumanInput({prompt:'Choose',maxLength:1});
    process.send({type:'result',result}); process.disconnect();`;
  const child = fork(new URL('../../tools/humanInput.js', import.meta.url), [], {
    execArgv: ['--input-type=module', '-e', script],
    env: { ...process.env, TESTRONAUT_CONTROL_PATH: file, TESTRONAUT_HUMAN_INPUT_TRANSPORT: 'ipc' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const messages = [];
  child.on('message', message => messages.push(message));
  const eventually = async check => { for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Timed out waiting for child state'); };
  try {
    await eventually(() => messages.some(message => message.type === 'testronaut:human_input_request'));
    const request = messages[0];
    await writeFile(file, JSON.stringify({ state: 'pause_requested', requestId: 'control' }));
    await eventually(async () => { try { return JSON.parse(await readFile(file, 'utf8')).state === 'paused'; } catch { return false; } });
    expect(messages.some(message => message.type === 'result')).toBe(false);
    child.send({ type: 'testronaut:human_input_response', requestId: request.requestId, value: '1' });
    await eventually(() => messages.some(message => message.type === 'testronaut:human_input_closed'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(messages.some(message => message.type === 'result')).toBe(false);
    await writeFile(file, JSON.stringify({ state: 'running', requestId: 'control' }));
    await eventually(() => messages.some(message => message.type === 'result'));
    expect(messages.find(message => message.type === 'result').result).toMatchObject({ value: '1', browserControlReturned: true });
    expect(messages.find(message => message.type === 'testronaut:human_input_closed').accepted).toBe(true);
  } finally { child.kill(); await rm(directory, { recursive: true, force: true }); }
});

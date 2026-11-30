import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdBrowserOpenForReview, waitForExternalControl } from '../../core/externalControl.js';

describe('external browser control', () => {
  it('acknowledges a pause and waits for control to return', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'testronaut-control-'));
    const file = join(directory, 'control.json');
    await writeFile(file, JSON.stringify({ state: 'pause_requested', requestId: 'one' }));
    const waiting = waitForExternalControl(file, { intervalMs: 5 });
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(JSON.parse(await readFile(file, 'utf8')).state).toBe('paused');
    await writeFile(file, JSON.stringify({ state: 'running', requestId: 'one' }));
    await expect(waiting).resolves.toMatchObject({ resumed: true });
  });

  it('returns immediately when no pause was requested', async () => {
    await expect(waitForExternalControl('/tmp/does-not-exist-control.json')).resolves.toEqual({ resumed: false });
  });

  it('holds a completed browser until the user releases review control', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'testronaut-review-'));
    const file = join(directory, 'control.json');
    await writeFile(file, JSON.stringify({ state: 'running' }));
    const holding = holdBrowserOpenForReview(file, { timeoutSeconds: 2, intervalMs: 5 });
    await new Promise(resolve => setTimeout(resolve, 15));
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ state: 'paused', phase: 'review' });
    await writeFile(file, JSON.stringify({ state: 'running' }));
    await expect(holding).resolves.toEqual({ held: true, released: true });
  });
});

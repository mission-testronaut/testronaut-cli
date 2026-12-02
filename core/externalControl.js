import { readFile, rename, writeFile } from 'node:fs/promises';

async function readState(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
}

async function writeState(path, value) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, path);
}

export async function waitForExternalControl(path = process.env.TESTRONAUT_CONTROL_PATH, { intervalMs = 200, signal } = {}) {
  if (!path) return { resumed: false };
  const requested = await readState(path);
  if (requested?.state === 'cancelled') throw new Error('Browser control session was cancelled.');
  if (!['pause_requested', 'paused'].includes(requested?.state)) return { resumed: false };

  if (requested.state === 'pause_requested') await writeState(path, { ...requested, state: 'paused', pausedAt: new Date().toISOString() });
  while (true) {
    if (signal?.aborted) return { resumed: false };
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const current = await readState(path);
    if (current?.state === 'cancelled') throw new Error('Browser control session was cancelled.');
    if (current?.state === 'running') return { resumed: true, resumedAt: new Date().toISOString() };
  }
}

export async function holdBrowserOpenForReview(path = process.env.TESTRONAUT_CONTROL_PATH, { timeoutSeconds, intervalMs = 200 } = {}) {
  const seconds = Number(timeoutSeconds ?? process.env.TESTRONAUT_LIVE_VIEW_LINGER_SECONDS ?? 0);
  if (!path || !Number.isFinite(seconds) || seconds <= 0) return { held: false };
  const current = await readState(path);
  if (current?.state === 'cancelled') return { held: false };
  const deadline = Date.now() + Math.min(seconds, 300) * 1000;
  await writeState(path, { state: 'paused', phase: 'review', pausedAt: new Date().toISOString() });
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const state = await readState(path);
    if (state?.state === 'running' || state?.state === 'cancelled') return { held: true, released: true };
  }
  return { held: true, released: false };
}

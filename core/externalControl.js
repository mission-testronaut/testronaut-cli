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

export async function waitForExternalControl(path = process.env.TESTRONAUT_CONTROL_PATH, { intervalMs = 200 } = {}) {
  if (!path) return { resumed: false };
  const requested = await readState(path);
  if (requested?.state !== 'pause_requested') return { resumed: false };

  await writeState(path, { ...requested, state: 'paused', pausedAt: new Date().toISOString() });
  while (true) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const current = await readState(path);
    if (current?.state === 'cancelled') throw new Error('Browser control session was cancelled.');
    if (current?.state === 'running') return { resumed: true, resumedAt: new Date().toISOString() };
  }
}

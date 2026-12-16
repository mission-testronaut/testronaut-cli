import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

for (const kind of ['missing-key', 'module-error']) {
  test(`managed ${kind} produces a safe report instead of exiting without one`, () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'managed-startup-report-'));
    try {
      mkdirSync(path.join(cwd, 'missions'));
      const runner = new URL('../../runner/testronaut.js', import.meta.url).href;
      const source = kind === 'missing-key'
        ? `import { runMissions } from ${JSON.stringify(runner)}; export async function executeMission() { return runMissions({ mission: 'Synthetic checkpoint' }, 'Startup test'); }`
        : 'export async function executeMission() { throw new Error("sensitive-fixture-value"); }';
      writeFileSync(path.join(cwd, 'missions/checkpoint.mission.mjs'), source);
      const reportDir = path.join(cwd, 'reports');
      const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../bin/cli.js', import.meta.url)), path.join(cwd, 'missions/checkpoint.mission.mjs'), '--no-human-input', '--no-screenshots'], {
        cwd, encoding: 'utf8', timeout: 30_000,
        env: { ...process.env, OPENAI_API_KEY: '', TESTRONAUT_PROVIDER: 'openai', TESTRONAUT_MODEL: 'gpt-4o-mini', TESTRONAUT_MANAGED_TAKEOVER: '1', MANAGED_RUN_ID: 'synthetic-startup', TESTRONAUT_MANAGED_REPORT_DIR: reportDir },
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      const raw = readFileSync(path.join(reportDir, 'synthetic-startup.json'), 'utf8');
      const report = JSON.parse(raw);
      expect(report.missions[0]).toMatchObject({ status: 'failed', startupFailureCode: kind === 'missing-key' ? 'missing_openai_key' : 'mission_startup_failed' });
      expect(raw).not.toContain('sensitive-fixture-value');
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
}

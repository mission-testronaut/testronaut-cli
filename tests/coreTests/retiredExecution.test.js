import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertOrdinaryExecution, ordinaryExecutionArgs } from '../../core/retiredExecution.js';

describe('retired research compatibility', () => {
  it('preserves ordinary tools and unrelated JEV/experiment metadata', () => {
    expect(() => assertOrdinaryExecution({ execution: { strategy: 'tools' }, optimization: { mode: 'live' } }, {
      TESTRONAUT_EXECUTION_STRATEGY: 'tools', TESTRONAUT_EXPERIMENT_COMPACT_FIRST: '0',
      TESTRONAUT_EXPERIMENT_AGGREGATION: '0', TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY: 'off',
      TESTRONAUT_EXPERIMENT_ID: 'existing-jev-benchmark', TESTRONAUT_JEV_ROUTING: '1',
    })).not.toThrow();
    expect(ordinaryExecutionArgs(['mission.js', '--execution-strategy', 'tools', '--json'], {})).toEqual(['mission.js', '--json']);
  });
  it.each(['batch', 'code', 'unknown', ''])('rejects retired/unknown CLI mode %s', mode => {
    expect(() => ordinaryExecutionArgs([`--execution-strategy=${mode}`], {})).toThrow(/no longer supported/);
  });
  it('rejects missing or repeated conflicting mode values', () => {
    expect(() => ordinaryExecutionArgs(['--execution-strategy'], {})).toThrow();
    expect(() => ordinaryExecutionArgs(['--execution-strategy=code', '--execution-strategy=tools'], {})).toThrow();
  });
  it.each([{ strategy: 'code' }, { strategy: 'batch' }, { strategy: 'tools', allowedOrigins: [] }, { timeoutMs: 1000 }, null])('rejects retired configuration independently of env overrides: %j', execution => {
    expect(() => assertOrdinaryExecution({ execution }, { TESTRONAUT_EXECUTION_STRATEGY: 'tools' })).toThrow(/no longer supported/);
  });
  it.each([
    ['TESTRONAUT_EXECUTION_STRATEGY', 'code'], ['TESTRONAUT_EXECUTION_ORIGINS', 'https://example.test'],
    ['TESTRONAUT_EXPERIMENT_COMPACT_FIRST', '1'], ['TESTRONAUT_EXPERIMENT_AGGREGATION', '1'],
    ['TESTRONAUT_EXPERIMENT_EVIDENCE_DIR', '/tmp/evidence'], ['TESTRONAUT_REQUEST_TRACE', '/tmp/trace'],
    ['TESTRONAUT_CONTINUITY_DIR', '/tmp/continuity'], ...['bounded','no-stub','no-window','index','memory','reconcile'].map(mode=>['TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY',mode]),
  ])('rejects exact retired environment setting %s=%s', (key,value) => {
    expect(() => assertOrdinaryExecution({}, { [key]: value })).toThrow(key);
  });
  it('rejects CLI and config before mission/browser startup and keeps tools compatibility', () => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'retired-execution-'));
    const cli = path.resolve(import.meta.dirname, '../../bin/cli.js');
    const run = args => spawnSync(process.execPath, [cli,...args], { cwd, env: { PATH: process.env.PATH }, encoding:'utf8' });
    try {
      const rejected = run(['--execution-strategy=code','--help']);
      expect(rejected.status).toBe(1); expect(rejected.stderr).toContain('no longer supported');
      expect(run(['--execution-strategy=tools','--help']).status).toBe(0);
      writeFileSync(path.join(cwd,'testronaut-config.json'), JSON.stringify({execution:{strategy:'batch'}}));
      const config = run(['config']);
      expect(config.status).not.toBe(0); expect(config.stderr).toContain('execution.strategy is no longer supported');
    } finally { rmSync(cwd,{recursive:true,force:true}); }
  });
});

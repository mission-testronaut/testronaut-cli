import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { generateHtmlReport } from '../../tools/generateHtmlReport.js';

let tmpDir;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testronaut-report-'));
});

afterEach(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

describe('generateHtmlReport', () => {
  it('labels assisted passes and escapes intervention details', () => {
    const outPath = path.join(tmpDir, 'assisted.html');
    generateHtmlReport({ missions: [{ missionName: 'Checkout', status: 'passed', humanAssisted: true,
      interventions: [{ category: 'captcha', reason: '<script>unsafe</script>', outcome: 'returned', durationMs: 1250 }], steps: [] }] }, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Human assisted');
    expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
    expect(html).toContain('returned · 1250ms');
  });

  it('distinguishes evidence-backed completion from limited-evidence reports', () => {
    const outPath = path.join(tmpDir, 'verification-levels.html');
    generateHtmlReport({ missions: [{
      missionName: 'Work package',
      status: 'passed',
      verification: 'limited_evidence',
      steps: [{ turn: 0, result: '⚠️ Completion reported · limited evidence' }],
    }, {
      missionName: 'Dialogs',
      status: 'passed',
      verification: 'evidence_recorded',
      steps: [{ turn: 0, result: '✅ Mission accomplished · evidence recorded' }],
    }] }, outPath);

    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('⚠️ Passed · limited evidence');
    expect(html).toContain('⚠️ Completion reported · limited evidence');
    expect(html).toContain('✅ Passed · evidence recorded');
    expect(html).toContain('✅ Mission accomplished · evidence recorded');
    expect(html).toContain('step-result warn');
  });

  it('renders recovered status and recovery evidence', () => {
    const outPath = path.join(tmpDir, 'recovered.html');
    generateHtmlReport({ summary: { passed: 0, recovered: 1, failed: 0 }, missions: [{
      missionName: 'Chat', status: 'recovered', recoveries: [{ turn: 1, action: 'reload', reason: 'message missing', screenshot: './screenshots/recovery.png' }], steps: [],
    }] }, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Passed after recovery');
    expect(html).toContain('Recovered: 1');
    expect(html).toContain('message missing');
    expect(html).toContain('./screenshots/recovery.png');
  });
  it('renders human handoffs separately from failures', () => {
    const outPath = path.join(tmpDir, 'human-action.html');
    generateHtmlReport({ summary: { humanActionRequired: 1, failed: 0 }, missions: [{
      missionName: 'Protected survey', status: 'human_action_required', humanAction: { category: 'bot_check' }, steps: [],
    }] }, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Human action required');
    expect(html).toContain('Human action: 1');
  });
  it('points local reports to hosted analytics for the same run', () => {
    const report = { runId: 'run_analytics_123', missions: [] };
    const outPath = path.join(tmpDir, 'analytics-cta.html');
    generateHtmlReport(report, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Need deeper analytics?');
    expect(html).toContain('filtered and cumulative token, estimated-cost, and duration charts');
    expect(html).toContain('testronaut upload run_analytics_123');
    expect(html).toContain('aria-label="Copy upload command"');
    expect(html).toContain("navigator.clipboard.writeText(command)");
    expect(html).toContain('id="analytics-toggle" aria-expanded="true"');
    expect(html).toContain("card.classList.toggle('collapsed', expanded)");
    expect(html).toContain('href="https://mission.testronaut.app/"');
    expect(html).toContain('href="https://docs.testronaut.app/docs/category/reports-and-mission-control"');
    expect(html.indexOf('<aside class="analytics-cta">')).toBeLessThan(html.indexOf('<div class="summary">'));
  });

  it('renders explicit suite, mission, and turn durations', () => {
    const report = {
      runId: 'timed_run',
      durationMs: 6500,
      missions: [{
        missionName: 'Timed Mission',
        submissionType: 'mission',
        status: 'passed',
        durationMs: 2500,
        steps: [{ turn: 0, result: '✅ Mission accomplished', durationMs: 1250 }],
      }],
    };
    const outPath = path.join(tmpDir, 'timed.html');
    generateHtmlReport(report, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('<strong>Duration:</strong> 6.50s');
    expect(html).toContain('duration: 2.50s');
    expect(html).toContain('Turn 1 • 1.25s');
  });

  it('renders viewer-local timestamps while retaining exact UTC values', () => {
    const outPath = path.join(tmpDir, 'timestamps.html');
    generateHtmlReport({
      startTime: '2026-11-22T18:03:27.488Z',
      endTime: 'invalid',
      missions: [],
    }, outPath);
    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('datetime="2026-11-22T18:03:27.488Z"');
    expect(html).toContain('title="Exact UTC: 2026-11-22T18:03:27.488Z"');
    expect(html).toContain("new Intl.DateTimeFormat(undefined");
    expect(html).toContain("timeZoneName: 'short'");
    expect(html).toContain('<strong>End:</strong> —');
  });

  it('writes an HTML report containing mission and retry metadata', () => {
    const report = {
      runId: 'run_test',
      llm: { provider: 'anthropic', model: 'claude-sonnet-5' },
      cli: { version: '1.7.0' },
      missions: [
        {
          missionName: 'Mission A',
          submissionType: 'mission',
          submissionName: 'Main',
          file: 'missions/login.mission.ts',
          status: 'passed',
          tags: ['smoke'],
          steps: [
            {
              turn: 0,
              retryAttempt: 2,
              retryLimit: 5,
              events: ['did something'],
              result: '⚠️ Navigation issue',
              summary: 'Do thing',
              tokensUsed: 10,
              totalTokensUsed: 20,
            },
          ],
        },
      ],
    };

    const outPath = path.join(tmpDir, 'report.html');
    const written = generateHtmlReport(report, outPath);

    expect(written).toBe(outPath);
    expect(fs.existsSync(outPath)).toBe(true);
    const html = fs.readFileSync(outPath, 'utf8');

    expect(html).toContain('Testronaut Report');
    expect(html).toContain('Mission Control · Flight Report');
    expect(html).toContain('--orange:#ff8a43');
    expect(html).toContain('--cyan:#79d7df');
    expect(html).toContain('Mission A');
    expect(html).toContain('Turn 1 (re-attempt 1/5)');
    expect(html).toContain('⚠️ Navigation issue');
    expect(html).toContain('data-tag="smoke"');
    expect(html).toContain('data-tags="smoke"');
    expect(html).toContain('CLI version:</strong> 1.7.0');
    expect(html).toContain('missions/login.mission.ts');
    expect(html).toContain('data-tag="untagged"');
    expect(html).toContain('id="match-count"');
    expect(html).toContain('No missions match these tags');
    expect(html).toContain('Keep missions that do not match visible');
    expect(html).not.toContain('<div class="pill">LLM:');
    expect(html).not.toContain('<strong>LLM:</strong>');
    expect(html).toContain('title="Anthropic"');
    expect(html).toContain('<strong>claude-sonnet-5</strong>');
  });

  it('escapes unsafe text in output', () => {
    const report = {
      runId: 'run<&>',
      missions: [
        {
          missionName: 'Mission <X>',
          submissionType: 'mission',
          submissionName: 'Main',
          status: 'passed',
          steps: [
            {
              turn: 0,
              retryAttempt: 1,
              events: ['<script>alert(1)</script>'],
              result: '🚀 Progressing',
              summary: '<b>bold</b>',
            },
          ],
        },
      ],
    };

    const outPath = path.join(tmpDir, 'safe.html');
    generateHtmlReport(report, outPath);
    const html = fs.readFileSync(outPath, 'utf8');

    expect(html).toContain('run&lt;&amp;&gt;');
    expect(html).toContain('Mission &lt;X&gt;');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });

  it('renders the OpenAI logo and model without a textual LLM label', () => {
    const outPath = path.join(tmpDir, 'openai.html');
    generateHtmlReport({ runId: 'openai_run', llm: { provider: 'openai', model: 'gpt-5.6' } }, outPath);
    const html = fs.readFileSync(outPath, 'utf8');

    expect(html).toContain('title="OpenAI"');
    expect(html).toContain('<strong>gpt-5.6</strong>');
    expect(html).not.toContain('<strong>LLM:</strong>');
  });

  it('renders native dialog evidence as a clearly labeled report visualization', () => {
    const outPath = path.join(tmpDir, 'dialogs.html');
    generateHtmlReport({ missions: [{
      missionName: 'Dialogs', status: 'passed', steps: [{
        turn: 0,
        result: '🚀 Progressing',
        events: ['dialog handled'],
        dialogs: [{
          event: 'javascript_dialog',
          type: 'prompt',
          message: 'Name the suspicious crewmate:',
          defaultValueProvided: true,
          inputProvided: true,
          action: 'accept',
          matched: true,
          outcome: 'accept',
          pageUrl: 'https://example.test/dashboard',
        }],
      }],
    }] }, outPath);

    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Report visualization · not a literal browser screenshot');
    expect(html).toContain('Browser-native prompt');
    expect(html).toContain('Name the suspicious crewmate:');
    expect(html).toContain('•••••••• · input provided');
    expect(html).toContain('dialog-button chosen">Accept');
    expect(html).not.toContain('>Red</div>');
  });

  it('renders run, mission, and step Jev token spend', () => {
    const steps = [{
      turn: 0,
      result: '✅ Mission accomplished (Jev verified)',
      tokensUsed: 500,
      inputTokens: 450,
      outputTokens: 50,
      events: [],
      jevShadow: {
        status: 'ok',
        usage: { input_tokens: 1000, output_tokens: 25 },
        latencyMs: 100,
        completionGate: { candidate: true },
      },
      jevGate: { triggered: true },
    }];
    const outPath = path.join(tmpDir, 'jev.html');
    generateHtmlReport({
      runId: 'jev_run',
      llm: { provider: 'openai', model: 'gpt-5.6-terra' },
      summary: { totalMissions: 1, passed: 1, failed: 0 },
      jevShadow: {
        evaluations: 1,
        completed: 1,
        errors: 0,
        skipped: 0,
        inputTokens: 1000,
        outputTokens: 25,
        estimatedInputCostUsd: 0.000042,
      },
      missions: [{ missionName: 'Jev Mission', status: 'passed', steps }],
    }, outPath);

    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('<strong>gpt-5.6-terra</strong>');
    expect(html).toContain('title="Jev"');
    expect(html).toContain('<strong>Jev</strong>');
    expect(html).toContain('Model tokens: 500 (450 in / 50 out)');
    expect(html).toContain('Jev tokens: 1,000 in / 25 out');
    expect(html).toContain('Jev: 1,000 in / 25 out');
    expect(html).not.toContain('estimated spend');
    expect(html).not.toContain('est. $');
    expect(html).not.toContain('strategy eval');
  });

  it('breaks dynamically routed token usage down by model', () => {
    const outPath = path.join(tmpDir, 'routed.html');
    generateHtmlReport({
      runId: 'routed_run',
      llm: { provider: 'openai', model: 'gpt-5.6-terra' },
      optimization: { configured: true, objective: 'cost', mode: 'live' },
      missions: [{
        missionName: 'Routed Mission', status: 'passed', steps: [
          { turn: 0, model: 'gpt-5.6-terra', tokensUsed: 100, inputTokens: 90, outputTokens: 10, result: '🚀 Progressing' },
          { turn: 1, model: 'gpt-5.6-luna', tokensUsed: 40, inputTokens: 35, outputTokens: 5, result: '🚀 Progressing', modelRouting: { applied: true } },
        ],
      }],
    }, outPath);

    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('<strong>gpt-5.6-terra + gpt-5.6-luna</strong>');
    expect(html).toContain('gpt-5.6-terra tokens: 100 (90 in / 10 out)');
    expect(html).toContain('gpt-5.6-luna tokens: 40 (35 in / 5 out)');
    expect(html).toContain('By model: gpt-5.6-terra 100 / gpt-5.6-luna 40');
    expect(html).toContain('routed by Jev');
    expect(html).toContain('Optimization: cost (live)');
  });

  it('makes skipped Jev evaluations visible', () => {
    const outPath = path.join(tmpDir, 'jev-skipped.html');
    generateHtmlReport({
      runId: 'jev_skipped',
      jevShadow: { evaluations: 3, completed: 0, errors: 0, skipped: 3, inputTokens: 0, outputTokens: 0 },
    }, outPath);

    const html = fs.readFileSync(outPath, 'utf8');
    expect(html).toContain('Jev skipped: 3');
    expect(html).not.toContain('Jev estimated spend:');
  });
});

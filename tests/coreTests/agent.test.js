// tests/coreTests/agent.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// 1) Provide a constructable mock without using `vi` inside the factory.
vi.mock('../../tools/chromeBrowser.js', () => {
  function ChromeBrowser() {}
  ChromeBrowser.prototype.start = async function () {};
  ChromeBrowser.prototype.close = async function () {};
  ChromeBrowser.prototype.probe = async function () { return { passed: true }; };
  return { ChromeBrowser };
});

// Keep turnLoop simple; using vi is fine here (no factory-hoist issue)
vi.mock('../../core/turnLoop.js', () => ({
  turnLoop: vi.fn(),
}));

vi.mock('../../core/externalControl.js', () => ({
  holdBrowserOpenForReview: vi.fn(),
}));

import { ChromeBrowser } from '../../tools/chromeBrowser.js';
import { turnLoop } from '../../core/turnLoop.js';
import * as localHumanControl from '../../core/localHumanControl.js';
import { runAgent } from '../../core/agent.js';
import { resetLaunchProtocols } from '../../core/launchProtocol.js';
import { holdBrowserOpenForReview } from '../../core/externalControl.js';

let startSpy, closeSpy;

describe('core/agent.runAgent', () => {
  beforeEach(() => {
    // 2) Spy on prototype methods AFTER import time
    startSpy = vi.spyOn(ChromeBrowser.prototype, 'start').mockResolvedValue();
    closeSpy = vi.spyOn(ChromeBrowser.prototype, 'close').mockResolvedValue();
    vi.clearAllMocks();
    resetLaunchProtocols();
    delete process.env.TESTRONAUT_SESSION_MODE;
  });

  afterEach(() => {
    startSpy.mockRestore();
    closeSpy.mockRestore();
  });

  it.each(['returned', 'timed_out'])('reports local intervention %s and closes its browser', async outcome => {
    const controller = { history: [], start: vi.fn(), close: vi.fn() };
    const spy = vi.spyOn(localHumanControl, 'createLocalHumanControl').mockReturnValue(controller);
    turnLoop.mockImplementationOnce(async () => {
      controller.history.push({ category: 'captcha', reason: 'Fixture', outcome, durationMs: 100 });
      if (outcome !== 'returned') throw new localHumanControl.HumanControlStopped(outcome);
      return { success: true };
    });
    try {
      const results = await runAgent([{ goal: 'Test fixture' }], 'Local takeover');
      expect(results[0]).toMatchObject({ humanAssisted: true, interventions: [{ outcome }],
        status: outcome === 'returned' ? 'passed' : 'human_action_required' });
      expect(controller.close).toHaveBeenCalledOnce();
      expect(closeSpy).toHaveBeenCalledOnce();
    } finally { spy.mockRestore(); }
  });

  it('runs all goals and returns missionResults (all passed)', async () => {
    turnLoop
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true });

    const goals = [
      { goal: 'Do A', submissionType: 'mission', submissionName: 'A' },
      { goal: 'Do B', submissionType: 'mission', submissionName: 'B' },
    ];

    const res = await runAgent(goals, 'My Mission', 10);

    // Browser lifecycle
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(holdBrowserOpenForReview).toHaveBeenCalledTimes(1);

    // turnLoop called once per goal and receives maxTurns
    expect(turnLoop).toHaveBeenCalledTimes(2);
    expect(turnLoop.mock.calls[0][2]).toBe(10);
    expect(turnLoop.mock.calls[1][2]).toBe(10);

    expect(res).toHaveLength(2);
    expect(res[0].status).toBe('passed');
    expect(res[1].status).toBe('passed');
    expect(res[0].durationMs).toEqual(expect.any(Number));
    expect(res[0].endTime).toBeGreaterThanOrEqual(res[0].startTime);
  });

  it('stops early on first failure and returns partial results', async () => {
    turnLoop.mockResolvedValueOnce({ success: false });

    const res = await runAgent(
      [
        { goal: 'A', submissionType: 'mission', submissionName: 'A' },
        { goal: 'B', submissionType: 'mission', submissionName: 'B' },
      ],
      'Fail Mission',
      7
    );

    expect(turnLoop).toHaveBeenCalledTimes(1);
    expect(res).toHaveLength(1);
    expect(res[0].status).toBe('failed');
    expect(holdBrowserOpenForReview).not.toHaveBeenCalled();
  });

  it('returns a mission-level human question without waiting for browser review', async () => {
    turnLoop.mockResolvedValueOnce({
      success: false,
      finalMessage: 'FAILURE: HUMAN_INPUT_REQUIRED[CHOICE]: How was the visit? | OPTIONS: Good || Poor',
    });

    await runAgent([{ goal: 'Ask when feedback is missing' }], 'Question Mission', 7);

    expect(holdBrowserOpenForReview).not.toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('coerces non-string goal to string for the user message', async () => {
    turnLoop.mockResolvedValueOnce({ success: true });

    await runAgent([{ goal: { toString: () => 'coerced text' } }], 'Coerce', 5);

    const messages = turnLoop.mock.calls[0][1];
    expect(messages[1]).toEqual({ role: 'user', content: 'coerced text' });
  });

  it('deep-clones steps so external mutations do not leak', async () => {
    turnLoop.mockImplementationOnce(async (browser, messages, maxTurns, ct, rc, cs, ctx) => {
      ctx.steps.push({ result: 'SUCCESS: step1' });
      return { success: true };
    });

    const res1 = await runAgent([{ goal: 'Check clone' }], 'Clone Test', 3);
    res1[0].steps[0].result = 'TAMPERED';

    turnLoop.mockImplementationOnce(async (browser, messages, maxTurns, ct, rc, cs, ctx) => {
      ctx.steps.push({ result: 'SUCCESS: step2' });
      return { success: true };
    });

    const res2 = await runAgent([{ goal: 'Check clone' }], 'Clone Test 2', 3);
    expect(res1[0].steps[0].result).toBe('TAMPERED');
    expect(res2[0].steps[0].result).toBe('SUCCESS: step2');
  });

  it('attaches telemetry recorded during each goal to that result', async () => {
    turnLoop.mockImplementationOnce(async (browser, messages, maxTurns, ct, rc, cs, ctx) => {
      ctx.groundControl.telemetry.push({ kind: 'note', text: 'durable observation' });
      return { success: true };
    });
    const [result] = await runAgent([{ goal: 'Observe' }], 'Telemetry', 3);
    expect(result.telemetry).toEqual([{ kind: 'note', text: 'durable observation' }]);
  });

  it('marks a successful goal recovered and enforces permitted actions', async () => {
    turnLoop.mockImplementationOnce(async (browser, messages, maxTurns, ct, rc, cs, ctx) => {
      ctx.groundControl.recoveries.push({ turn: 2, action: 'reload', reason: 'message was missing' });
      return { success: true };
    });
    const [recovered] = await runAgent([{ goal: 'Observe' }], 'Recovery', 3, 2, { recovery: { permitted: ['reload'] } });
    expect(recovered.status).toBe('recovered');
    expect(recovered.recoveries).toEqual([{ turn: 2, action: 'reload', reason: 'message was missing' }]);

    turnLoop.mockImplementationOnce(async (browser, messages, maxTurns, ct, rc, cs, ctx) => {
      ctx.groundControl.recoveries.push({ turn: 1, action: 'resend', reason: 'submission disappeared' });
      return { success: true };
    });
    const [failed] = await runAgent([{ goal: 'Observe' }], 'Recovery', 3, 2, { recovery: { permitted: ['reload'] } });
    expect(failed.status).toBe('failed');
    expect(failed.recoveryPolicyViolation).toEqual(['resend']);
  });

  it('reuses a completed launch protocol after a passing shared-auth probe', async () => {
    process.env.TESTRONAUT_SESSION_MODE = 'shared-auth';
    const probeSpy = vi.spyOn(ChromeBrowser.prototype, 'probe').mockResolvedValue({
      passed: true,
      url: 'https://example.test/dashboard',
    });
    const goal = {
      goal: 'Log in',
      submissionType: 'premission',
      launchProtocol: { id: 'authenticated:user', probe: { selector: '#dashboard' } },
    };
    turnLoop.mockResolvedValueOnce({ success: true });
    await runAgent([goal], 'First', 3);
    turnLoop.mockResolvedValueOnce({ success: true });
    const [reused] = await runAgent([
      goal,
      { goal: 'Use the current dashboard', submissionType: 'mission' },
    ], 'Second', 3);

    expect(turnLoop).toHaveBeenCalledTimes(2);
    expect(probeSpy).toHaveBeenCalledWith({ selector: '#dashboard' });
    expect(reused.launchProtocol).toEqual({ id: 'authenticated:user', status: 'reused', probe: 'passed' });
    expect(reused.steps[0].tokensUsed).toBe(0);
    const mainMessages = turnLoop.mock.calls[1][1];
    expect(mainMessages[0].content).toContain('https://example.test/dashboard');
    expect(mainMessages[0].content).toContain('"loggedIn": true');
    probeSpy.mockRestore();
  });

  it('falls back to the original preMission when a reuse probe fails', async () => {
    process.env.TESTRONAUT_SESSION_MODE = 'shared-auth';
    const goal = {
      goal: 'Log in',
      submissionType: 'premission',
      launchProtocol: { id: 'authenticated:user', probe: { selector: '#dashboard' } },
    };
    turnLoop.mockResolvedValue({ success: true });
    await runAgent([goal], 'First', 3);
    const probeSpy = vi.spyOn(ChromeBrowser.prototype, 'probe').mockResolvedValueOnce({ passed: false, reason: 'signed out' });
    const [executed] = await runAgent([goal], 'Second', 3);

    expect(turnLoop).toHaveBeenCalledTimes(2);
    expect(executed.launchProtocol).toEqual({
      id: 'authenticated:user', status: 'executed', probe: 'failed', reason: 'signed out',
    });
    probeSpy.mockRestore();
  });

  it('includes missionName and submission metadata in results', async () => {
    turnLoop.mockResolvedValueOnce({ success: true });

    const res = await runAgent(
      [
        {
          goal: 'Meta',
          submissionType: 'mission',
          submissionName: 'MetaName',
          label: 'legacy-label',
        },
      ],
      'MetaMission',
      4
    );

    expect(res[0].missionName).toBe('MetaMission');
    expect(res[0].submissionType).toBe('mission');
    expect(res[0].submissionName).toBe('MetaName');
  });
});

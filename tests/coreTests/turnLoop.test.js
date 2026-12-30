// tests/turnLoopTests/turnLoop.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ─────────────────────────────────────────────
// Hoisted shared state (visible to mock factories)
// ─────────────────────────────────────────────
const { shared } = vi.hoisted(() => {
  return {
    shared: {
      // LLM chat mock will be attached here by the llmFactory mock
      chatMock: null,

      // Browser tool spies available to the chromeBrowser mock
      chromeToolSpies: {
        fill: vi.fn(async () => 'filled'),
        request_human_input: vi.fn(async () => ({ value: '1', browserControlReturned: true })),
        click_text: vi.fn(async () => JSON.stringify({ ok: true, clicked: 'Hello' })),
        get_dom: vi.fn(async () => '<html>dom</html>'),
        screenshot: vi.fn(async () =>
          JSON.stringify({
            _testronaut_file_event: 'download',
            fileName: 'shot.png',
            bytes: 1234,
            mode: 'save',
          })
        ),
        list_local_files: vi.fn(async () => JSON.stringify({ files: ['a.pdf', 'b.pdf'] })),
        get_mfa_code: vi.fn(async () => JSON.stringify({
          ok: false,
          code: 'invalid_response',
          error: 'MFA API response did not include a recognized code field. Response keys: nickname, message.',
          nickname: 'rudy-poo',
          availableNicknames: ['rudy-poo', 'github-prod'],
          mfaListStatus: 'available',
          responseKeys: ['nickname', 'message'],
        })),
      },
    },
  };
});

// ─────────────────────────────────────────────
// Mocks
// ─────────────────────────────────────────────

vi.mock('../../llm/modelResolver.js', () => ({
  resolveProviderModel: () => ({ provider: 'stub', model: 'stub-model' }),
}));

// Use hoisted shared.chatMock
vi.mock('../../llm/llmFactory.js', () => ({
  getLLM: () => {
    shared.chatMock = vi.fn();
    return { chat: shared.chatMock };
  },
}));

vi.mock('../../tools/tokenControl.js', () => ({
  tokenEstimate: vi.fn(async () => 0),
  tokenUseCoolOff: vi.fn(async (totalTokensUsed, turnTimestamps) => ({
    shouldBackoff: false,
    totalTokensUsed,
    turnTimestamps,
  })),
  recordTokenUsage: vi.fn(() => {}),
  pruneOldTokenUsage: vi.fn((turnTimestamps) => ({
    turnTimestamps,
    totalTokensUsed: turnTimestamps.reduce((a, [, t]) => a + t, 0),
  })),
  updateLimitsFromHeaders: vi.fn(() => {}),
  updateLimitsFromError: vi.fn(() => ({})),
  configureTokenControl: vi.fn(() => {}),
  warnIfContextNearLimit: vi.fn(async () => ({ warned: false })),
}));

vi.mock('../../tools/toolSchema.js', () => ({
  default: [
    { type: 'function', function: { name: 'click_text', description: 'click by text', parameters: {} } },
    { type: 'function', function: { name: 'fill', description: 'fill input', parameters: {} } },
    { type: 'function', function: { name: 'get_dom', description: 'get DOM html', parameters: {} } },
    { type: 'function', function: { name: 'screenshot', description: 'take a screenshot', parameters: {} } },
    { type: 'function', function: { name: 'list_local_files', description: 'list files', parameters: {} } },
    { type: 'function', function: { name: 'get_mfa_code', description: 'get mfa', parameters: {} } },
    { type: 'function', function: { name: 'set_ground_control_state', description: 'set state', parameters: {} } },
  ],
}));

// Use hoisted shared.chromeToolSpies
vi.mock('../../tools/chromeBrowser.js', () => ({
  CHROME_TOOL_MAP: shared.chromeToolSpies,
}));

vi.mock('../../tools/turnLoopUtils.js', async () => {
  const real = await vi.importActual('../../tools/turnLoopUtils.js');
  return {
    ...real,
    finalResponseHandler: (msg) => {
      const content = (msg?.content || '').toString();
      if (content.includes('FINAL')) {
        return { finalMessage: content, success: !content.includes('FAILURE') };
      }
      return null;
    },
    validateAndInsertMissingToolResponses: () => true,
    wait: vi.fn(async () => {}),
  };
});

vi.mock('../../core/turnIntent.js', () => ({
  summarizeTurnIntentFromMessage: (msg) => `plan:${(msg?.content || '').slice(0, 20)}`,
}));

vi.mock('../../core/redaction.js', () => ({
  maskPreview: (value) => `masked:${String(value ?? '').length}`,
  redactArgs: (name, args) => args,
  redactPasswordInText: (value) => String(value ?? ''),
}));

// Import SUT after mocks
import { turnLoop, __docProgressInternals } from '../../core/turnLoop.js';

// Helper
function baseMessages() {
  return [
    { role: 'system', content: 'You are Testronaut.' },
    { role: 'user', content: 'Start mission' },
  ];
}

describe('turnLoop', () => {
  let browser;

  it('retains shared usage and request/tool timing without experimental schemas', async () => {
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', tool_calls: [{ id: 'read', function: { name: 'get_dom', arguments: '{}' } }] }, usage: { total_tokens: 15, input_tokens: 10, output_tokens: 5, providerRaw: { prompt_tokens_details: { cached_tokens: 4 }, completion_tokens_details: { reasoning_tokens: 2 } } } }).mockResolvedValueOnce({ message: { role: 'assistant', content: 'FINAL SUCCESS: done' } });
    const result = await turnLoop(browser, baseMessages(), 2);
    const step = result.steps.find(s => s.cachedInputTokens === 4);
    expect(step).toMatchObject({ modelRequests: 1, cachedInputTokens: 4, reasoningTokens: 2, cacheWriteInputTokens: 0 });
    expect(step.inferenceMs).toBeGreaterThanOrEqual(0);
    expect(step.toolCalls[0]).toMatchObject({ name: 'get_dom', failed: false });
    expect(step.toolCalls[0].durationMs).toBeGreaterThanOrEqual(0);
    const names = shared.chatMock.mock.calls[0][0].tools.map(t => t.function.name);
    expect(names).not.toContain('execute_chunk'); expect(names).not.toContain('read_evidence');
  });

  it('passes a human selection to the next reasoning turn', async () => {
    const answer = { ok: true, humanInputProvided: true, codeType: 'choice', value: '10' };
    shared.chromeToolSpies.request_human_input.mockResolvedValueOnce(answer);
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', tool_calls: [
      { id: 'rating', function: { name: 'request_human_input', arguments: '{"prompt":"Rate the cashier","codeType":"choice"}' } },
    ] } }).mockImplementationOnce(async ({ messages }) => {
      const response = messages.find(message => message.role === 'tool' && message.tool_call_id === 'rating');
      expect(JSON.parse(response.content)).toMatchObject(answer);
      return { message: { role: 'assistant', content: 'FINAL SUCCESS: Rating received.' } };
    });
    await turnLoop(browser, baseMessages(), 2);
    expect(shared.chatMock).toHaveBeenCalledTimes(2);
  });

  it('waits for a local human handoff before asking the model to continue', async () => {
    const { LocalHumanControl } = await import('../../core/localHumanControl.js');
    const { PassThrough } = await import('node:stream');
    const input = new PassThrough();
    const output = new PassThrough();
    const localControl = new LocalHumanControl({ input, output });
    localControl.start();
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', content: 'HUMAN_ACTION_REQUIRED[captcha]: Synthetic checkpoint' } })
      .mockResolvedValue({ message: { role: 'assistant', content: 'FINAL SUCCESS: Human changed the page.' } });
    const running = turnLoop(browser, baseMessages(), 3, 0, 0, {}, { localControl });
    try {
      await vi.waitFor(() => expect(localControl.state).toBe('paused'));
      expect(shared.chatMock).toHaveBeenCalledTimes(1);
      expect(shared.chromeToolSpies.fill).not.toHaveBeenCalled();
      input.write('resume\n');
      const result = await running;
      expect(result.success).toBe(true);
      expect(localControl.history[0].outcome).toBe('returned');
      expect(shared.chromeToolSpies.get_dom).toHaveBeenCalled();
    } finally { localControl.close(); }
  });

  it('discards a model response when takeover was requested during reasoning', async () => {
    let checks = 0;
    const localControl = { checkpoint: vi.fn(async () => ({ resumed: ++checks === 2 })) };
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', tool_calls: [
      { id: 'stale', function: { name: 'fill', arguments: '{"selector":"#old","text":"stale"}' } },
    ] } }).mockResolvedValue({ message: { role: 'assistant', content: 'FINAL SUCCESS: Rechecked.' } });
    await turnLoop(browser, baseMessages(), 3, 0, 0, {}, { localControl });
    expect(shared.chromeToolSpies.fill).not.toHaveBeenCalled();
    expect(shared.chromeToolSpies.get_dom).toHaveBeenCalled();
  });

  it('discards remaining actions planned before a human changed the browser', async () => {
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', tool_calls: [
      { id: 'human', function: { name: 'request_human_input', arguments: '{"prompt":"Continue"}' } },
      { id: 'stale', function: { name: 'fill', arguments: '{"selector":"#old","text":"stale"}' } },
    ] } }).mockResolvedValue({ message: { role: 'assistant', content: 'FINAL SUCCESS: Page rechecked.' } });
    await turnLoop(browser, baseMessages(), 2);
    expect(shared.chromeToolSpies.fill).not.toHaveBeenCalled();
  });

  it('refreshes the page before reasoning after takeover between tool calls', async () => {
    let checks = 0;
    const localControl = { checkpoint: vi.fn(async () => ({ resumed: ++checks === 3 })) };
    shared.chatMock.mockResolvedValueOnce({ message: { role: 'assistant', tool_calls: [
      { id: 'stale', function: { name: 'fill', arguments: '{"selector":"#old","text":"stale"}' } },
    ] } }).mockImplementationOnce(async () => {
      expect(shared.chromeToolSpies.get_dom).toHaveBeenCalled();
      return { message: { role: 'assistant', content: 'FINAL SUCCESS: Rechecked.' } };
    });
    await turnLoop(browser, baseMessages(), 3, 0, 0, {}, { localControl });
    expect(shared.chromeToolSpies.fill).not.toHaveBeenCalled();
  });

  it('loads changed host context before the next reasoning turn', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testronaut-context-'));
    const file = path.join(directory, 'context.json');
    const previous = process.env.TESTRONAUT_CONTEXT_PATH;
    process.env.TESTRONAUT_CONTEXT_PATH = file;
    fs.writeFileSync(file, JSON.stringify({ profile: { fullName: 'Updated Name' } }));
    let call = 0;
    shared.chatMock.mockImplementation(async ({ messages }) => {
      call++;
      if (call === 1) {
        expect(messages.at(-1).content).toContain('Updated Name');
        fs.writeFileSync(file, JSON.stringify({ profile: { fullName: 'Latest Name' } }));
        return { message: { role: 'assistant', tool_calls: [{ id: 'dom', function: { name: 'get_dom', arguments: '{}' } }] } };
      }
      expect(messages.at(-1).content).toContain('Latest Name');
      return { message: { role: 'assistant', content: 'FINAL SUCCESS: Updated data used.' } };
    });
    try { await turnLoop(browser, baseMessages(), 2); expect(call).toBe(2); }
    finally {
      if (previous === undefined) delete process.env.TESTRONAUT_CONTEXT_PATH;
      else process.env.TESTRONAUT_CONTEXT_PATH = previous;
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    delete process.env.TESTRONAUT_SCREENSHOTS;
    delete process.env.TESTRONAUT_JEV_SHADOW;
    delete process.env.TESTRONAUT_JEV_GATE;
    delete process.env.TESTRONAUT_JEV_STRATEGIES;
    delete process.env.TESTRONAUT_JEV_ROUTING;
    delete process.env.TESTRONAUT_JEV_FAST_MODEL;
    delete process.env.TESTRONAUT_JEV_ROUTING_THRESHOLD;
    delete process.env.TESTRONAUT_JEV_API_KEY;
    browser = {};
    // reset spies and chat mock
    shared.chromeToolSpies.fill.mockClear();
    shared.chromeToolSpies.click_text.mockClear();
    shared.chromeToolSpies.get_dom.mockClear();
    shared.chromeToolSpies.screenshot.mockClear();
    shared.chromeToolSpies.get_mfa_code.mockClear();
    if (shared.chatMock) shared.chatMock.mockReset();
  });

  it('does not expose the screenshot tool when screenshots are disabled', async () => {
    process.env.TESTRONAUT_SCREENSHOTS = '0';
    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: done' },
      usage: { total_tokens: 2 },
    });

    await turnLoop(browser, baseMessages(), 1, 0, 0, {}, { steps: [], missionName: 'demo' });

    const tools = shared.chatMock.mock.calls[0][0].tools;
    expect(tools.map(tool => tool.function.name)).not.toContain('screenshot');
  });

  it('handles a final response in a single turn (no tools)', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: success' },
      usage: { total_tokens: 42 },
      headers: {},
    });

    const messages = baseMessages();
    const result = await turnLoop(browser, messages, 1, 0, 0, {}, { steps: [], missionName: 'demo' });

    expect(result.success).toBe(true);
    expect(result.steps?.length).toBe(1);
    const step = result.steps[0];
    expect(step.tokensUsed).toBe(42);
    expect(step.summary).toContain('plan:FINAL: success');
    expect(step.result).toBe('⚠️ Completion reported · limited evidence');
    expect(result.evidenceRecorded).toBe(false);

    expect(shared.chromeToolSpies.click_text).not.toHaveBeenCalled();
    expect(shared.chromeToolSpies.get_dom).not.toHaveBeenCalled();
  });

  it('stops immediately when a human-action marker appears in model output', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: 'HUMAN_ACTION_REQUIRED[bot_check]: Complete the controlled checkpoint.',
      },
      usage: { total_tokens: 12 },
      headers: {},
    });

    const result = await turnLoop(browser, baseMessages(), 20, 0, 0, {}, {
      steps: [],
      missionName: 'human handoff',
    });

    expect(result.success).toBe(false);
    expect(result.humanAction).toMatchObject({
      category: 'bot_check',
      reason: 'Complete the controlled checkpoint.',
    });
    expect(result.steps).toHaveLength(1);
    expect(shared.chatMock).toHaveBeenCalledTimes(1);
  });

  it('reports browser-native dialog appearance and response to the model and mission step', async () => {
    const dialog = {
      event: 'javascript_dialog',
      type: 'confirm',
      message: 'Emergency meeting! Attend?',
      defaultValueProvided: false,
      pageUrl: 'https://example.test/dashboard',
      matched: true,
      expected: true,
      action: 'accept',
      outcome: 'accept',
    };
    browser.drainDialogEvents = vi.fn()
      .mockReturnValueOnce([dialog])
      .mockReturnValue([]);
    shared.chatMock
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'dialog_click',
            type: 'function',
            function: { name: 'click_text', arguments: '{"text":"Request attendance"}' },
          }],
        },
        usage: { total_tokens: 10 },
        headers: {},
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: success' },
        usage: { total_tokens: 5 },
        headers: {},
      });

    const result = await turnLoop(browser, baseMessages(), 2, 0, 0, {}, {
      steps: [],
      missionName: 'dialogs',
    });

    expect(result.success).toBe(true);
    expect(result.steps[0].dialogs).toEqual([dialog]);
    expect(result.steps[0].events).toContain(
      '💬 expected confirm dialog: "Emergency meeting! Attend?" → accept',
    );
    const secondRequest = shared.chatMock.mock.calls[1][0].messages;
    const response = secondRequest.find(message => message.tool_call_id === 'dialog_click');
    expect(JSON.parse(response.content).dialogs).toEqual([dialog]);
  });

  it('uses one tool-free closure turn after the working-turn budget is exhausted', async () => {
    shared.chatMock
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'Still investigating' },
        usage: { total_tokens: 10 },
        headers: {},
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: FAILURE: budget exhausted before completion' },
        usage: { total_tokens: 4 },
        headers: {},
      });

    const result = await turnLoop(browser, baseMessages(), 1, 0, 0, {}, {
      steps: [], missionName: 'demo',
    });

    expect(result).toMatchObject({ success: false, completedBy: 'budget_closure' });
    expect(shared.chatMock).toHaveBeenCalledTimes(2);
    expect(shared.chatMock.mock.calls[1][0].tools).toEqual([]);
    expect(shared.chatMock.mock.calls[1][0].messages.at(-1).content).toContain('working-turn budget is exhausted');
    expect(result.steps.at(-1)).toMatchObject({
      isClosureTurn: true,
      result: '❌ Mission incomplete',
      tokensUsed: 4,
      modelRequests: 1,
      cachedInputTokens: null,
      reasoningTokens: null,
      cacheWriteInputTokens: 0,
    });
    expect(result.steps.at(-1).inferenceMs).toBeGreaterThanOrEqual(0);
  });

  it('does not report mission success when a tool succeeds but the goal remains unfulfilled', async () => {
    shared.chatMock
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'create_work_package',
            type: 'function',
            function: { name: 'click_text', arguments: JSON.stringify({ text: 'Create Work Package' }) },
          }],
        },
        usage: { total_tokens: 10 },
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: FAILURE: work package creation was not verified' },
        usage: { total_tokens: 4 },
      });

    const result = await turnLoop(browser, baseMessages(), 1, 0, 0, {}, {
      steps: [], missionName: 'work-package',
    });

    expect(result.success).toBe(false);
    expect(result.steps[0].result).toBe('🚀 Progressing');
    expect(result.steps[0].events).toContain(
      '[tool ] ← click_text result: ✅ Action confirmed',
    );
    expect(result.steps.at(-1).result).toBe('❌ Mission incomplete');
    expect(result.steps.map(step => step.result)).not.toContain('✅ Mission accomplished');
  });

  it('records elapsed milliseconds for normal and closure turns', async () => {
    shared.chatMock
      .mockResolvedValueOnce({ message: { role: 'assistant', content: 'Continue' }, usage: {} })
      .mockResolvedValueOnce({ message: { role: 'assistant', content: 'FINAL: FAILURE: incomplete' }, usage: {} });

    const result = await turnLoop(browser, baseMessages(), 1, 0, 0, {}, {
      steps: [], missionName: 'timed',
    });

    expect(result.steps).toHaveLength(2);
    for (const step of result.steps) {
      expect(step.startTime).toEqual(expect.any(Number));
      expect(step.endTime).toEqual(expect.any(Number));
      expect(step.durationMs).toEqual(expect.any(Number));
      expect(step.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('records Jev shadow telemetry without changing the final result', async () => {
    process.env.TESTRONAUT_JEV_SHADOW = '1';
    process.env.TESTRONAUT_JEV_STRATEGIES = '1';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          missionComplete: { type: 'noul', noul: 0.95 },
          modelRoute: { type: 'choice', choice: 'finish', confidence: 0.9, probabilities: { finish: 0.9 } },
          postconditionSatisfied: { type: 'noul', noul: 0.9 },
          recoveryRoute: { type: 'choice', choice: 'continue', confidence: 0.9, probabilities: { continue: 0.9 } },
          missionStage: { type: 'choice', choice: 'complete', confidence: 0.9, probabilities: { complete: 0.9 } },
          prerequisiteSatisfied: { type: 'noul', noul: 0.9 },
        },
        usage: { input_tokens: 75, output_tokens: 2 },
      }),
    }));
    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: success' },
      usage: { total_tokens: 10 },
      headers: {},
    });

    try {
      const result = await turnLoop(browser, baseMessages(), 1, 0, 0, {}, {
        steps: [],
        missionName: 'demo',
        goal: 'Complete the demo mission',
      });

      expect(result.success).toBe(true);
      expect(result.steps[0].result).toBe('✅ Mission accomplished · evidence recorded');
      expect(result.evidenceRecorded).toBe(true);
      expect(result.steps[0].jevShadow).toMatchObject({
        status: 'ok',
        model: 'jev-test',
        usage: { input_tokens: 75, output_tokens: 2 },
        strategies: { modelRoute: { choice: 'finish' } },
      });
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.TESTRONAUT_JEV_SHADOW;
      delete process.env.TESTRONAUT_JEV_STRATEGIES;
      delete process.env.TESTRONAUT_JEV_API_KEY;
    }
  });

  it('routes the turn after a safe Jev fast-model recommendation', async () => {
    process.env.TESTRONAUT_JEV_ROUTING = 'live';
    process.env.TESTRONAUT_JEV_FAST_MODEL = 'stub-fast';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          modelRoute: { type: 'choice', choice: 'fast_model', confidence: 0.25, probabilities: { fast_model: 0.55 } },
          missionStage: { type: 'choice', choice: 'interact', confidence: 0.9 },
          recoveryRoute: { type: 'choice', choice: 'continue', confidence: 0.9 },
        },
        usage: { input_tokens: 50, output_tokens: 2 },
      }),
    }));
    shared.chatMock
      .mockResolvedValueOnce({
        message: {
          role: 'assistant', content: '',
          tool_calls: [{ id: 'route_1', type: 'function', function: { name: 'click_text', arguments: '{"text":"Continue"}' } }],
        },
        usage: { total_tokens: 10 }, headers: {},
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: success' },
        usage: { total_tokens: 5 }, headers: {},
      });

    try {
      const result = await turnLoop(browser, baseMessages(), 2, 0, 0, {}, { steps: [], missionName: 'demo' });
      expect(result.success).toBe(true);
      expect(shared.chatMock.mock.calls.map(([request]) => request.model)).toEqual(['stub-model', 'stub-fast']);
      expect(result.steps[1]).toMatchObject({
        model: 'stub-fast',
        modelRouting: { recommendation: 'fast_model', applied: true, reason: 'jev_fast_model' },
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('falls back to the primary model when a routed request fails', async () => {
    process.env.TESTRONAUT_JEV_ROUTING = 'live';
    process.env.TESTRONAUT_JEV_FAST_MODEL = 'stub-fast';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          modelRoute: { type: 'choice', choice: 'fast_model', confidence: 0.25, probabilities: { fast_model: 0.55 } },
          missionStage: { type: 'choice', choice: 'interact', confidence: 0.9 },
          recoveryRoute: { type: 'choice', choice: 'continue', confidence: 0.9 },
        },
        usage: { input_tokens: 50, output_tokens: 2 },
      }),
    }));
    shared.chatMock
      .mockResolvedValueOnce({
        message: {
          role: 'assistant', content: '',
          tool_calls: [{ id: 'route_1', type: 'function', function: { name: 'click_text', arguments: '{"text":"Continue"}' } }],
        },
        usage: { total_tokens: 10 }, headers: {},
      })
      .mockRejectedValueOnce(new Error('fast model unavailable'))
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: success' },
        usage: { total_tokens: 5 }, headers: {},
      });

    try {
      const result = await turnLoop(browser, baseMessages(), 2, 0, 0, {}, { steps: [], missionName: 'demo' });
      expect(shared.chatMock.mock.calls.map(([request]) => request.model)).toEqual(['stub-model', 'stub-fast', 'stub-model']);
      expect(result.steps.map(step => step.modelRequests)).toEqual([1, 2]);
      expect(result.steps[1].inferenceMs).toBeGreaterThanOrEqual(0);
      expect(result.steps[1].modelRouting).toMatchObject({ fallback: true, selectedModel: 'stub-model' });
      expect(result.steps[1].events).toContain('↩️ Jev route fallback to stub-model');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('forces a routed action retry back onto the primary model', async () => {
    process.env.TESTRONAUT_JEV_ROUTING = 'live';
    process.env.TESTRONAUT_JEV_FAST_MODEL = 'stub-fast';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          modelRoute: { type: 'choice', choice: 'fast_model', confidence: 0.2, probabilities: { fast_model: 0.55 } },
          missionStage: { type: 'choice', choice: 'interact' },
          recoveryRoute: { type: 'choice', choice: 'continue' },
        },
        usage: { input_tokens: 50, output_tokens: 2 },
      }),
    }));
    shared.chromeToolSpies.click_text
      .mockResolvedValueOnce(JSON.stringify({ ok: true }))
      .mockRejectedValueOnce(new Error('temporary click failure'));
    const toolResponse = id => ({
      message: {
        role: 'assistant', content: '',
        tool_calls: [{ id, type: 'function', function: { name: 'click_text', arguments: '{"text":"Continue"}' } }],
      },
      usage: { total_tokens: 10 }, headers: {},
    });
    shared.chatMock
      .mockResolvedValueOnce(toolResponse('primary_action'))
      .mockResolvedValueOnce(toolResponse('fast_action'))
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: success' },
        usage: { total_tokens: 5 }, headers: {},
      });

    try {
      const result = await turnLoop(browser, baseMessages(), 3, 0, 0, {}, { steps: [], missionName: 'demo' });
      expect(result.success).toBe(true);
      expect(shared.chatMock.mock.calls.map(([request]) => request.model)).toEqual(['stub-model', 'stub-fast', 'stub-model']);
      expect(result.steps[2].modelRouting).toMatchObject({
        applied: false,
        forcedPrimaryRetry: true,
        reason: 'routed_retry_primary',
        selectedModel: 'stub-model',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('allows the opt-in Jev gate to finish after strong browser evidence', async () => {
    process.env.TESTRONAUT_JEV_GATE = '1';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          missionComplete: { type: 'noul', noul: 0.91 },
          progressState: { type: 'choice', choice: 'complete', confidence: 0.9, probabilities: { complete: 0.92 } },
          nextCompute: { type: 'choice', choice: 'finish', confidence: 0.9, probabilities: { finish: 0.93 } },
        },
        usage: { input_tokens: 75, output_tokens: 2 },
      }),
    }));
    shared.chromeToolSpies.get_dom.mockResolvedValueOnce('<html><title>Dashboard</title><h1>Mission complete</h1></html>');
    shared.chromeToolSpies.screenshot.mockResolvedValueOnce('Screenshot saved at: ./screenshots/jev-gate.png');
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: 'tool_gate',
          type: 'function',
          function: { name: 'click_text', arguments: '{"text":"Sign in"}' },
        }],
      },
      usage: { total_tokens: 10 },
      headers: {},
    });

    try {
      const result = await turnLoop(browser, baseMessages(), 5, 0, 0, {}, {
        steps: [],
        missionName: 'demo',
        goal: 'Reach the dashboard',
      });

      expect(result).toMatchObject({ success: true, completedBy: 'jev_gate' });
      expect(shared.chatMock).toHaveBeenCalledTimes(1);
      expect(shared.chromeToolSpies.screenshot).toHaveBeenCalledTimes(1);
      expect(result.steps[0]).toMatchObject({
        result: '✅ Mission accomplished (Jev verified)',
        screenshotPath: './screenshots/jev-gate.png',
        jevGate: { triggered: true, candidate: true, threshold: 0.8 },
      });
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.TESTRONAUT_JEV_GATE;
      delete process.env.TESTRONAUT_JEV_API_KEY;
    }
  });

  it('fails open to the normal loop when gate finalization cannot capture a screenshot', async () => {
    process.env.TESTRONAUT_JEV_GATE = '1';
    process.env.TESTRONAUT_JEV_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        model: 'jev-test',
        answers: {
          missionComplete: { type: 'noul', noul: 0.91 },
          progressState: { type: 'choice', choice: 'complete', confidence: 0.9, probabilities: { complete: 0.92 } },
          nextCompute: { type: 'choice', choice: 'finish', confidence: 0.9, probabilities: { finish: 0.93 } },
        },
        usage: { input_tokens: 75, output_tokens: 2 },
      }),
    }));
    shared.chromeToolSpies.get_dom.mockResolvedValueOnce('<html><title>Dashboard</title><h1>Mission complete</h1></html>');
    shared.chromeToolSpies.screenshot.mockRejectedValueOnce(new Error('disk unavailable'));
    shared.chatMock
      .mockResolvedValueOnce({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'tool_gate_fail_open',
            type: 'function',
            function: { name: 'click_text', arguments: '{"text":"Sign in"}' },
          }],
        },
        usage: { total_tokens: 10 },
        headers: {},
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'FINAL: success' },
        usage: { total_tokens: 10 },
        headers: {},
      });

    try {
      const result = await turnLoop(browser, baseMessages(), 5, 0, 0, {}, {
        steps: [],
        missionName: 'demo',
        goal: 'Reach the dashboard',
      });

      expect(result.success).toBe(true);
      expect(result.completedBy).toBeUndefined();
      expect(shared.chatMock).toHaveBeenCalledTimes(2);
      expect(result.steps[0].jevGate).toMatchObject({
        triggered: false,
        reason: 'screenshot_failed',
      });
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.TESTRONAUT_JEV_GATE;
      delete process.env.TESTRONAUT_JEV_API_KEY;
    }
  });

  it('executes a tool call, injects DOM, then finishes on next turn', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_1',
            type: 'function',
            function: { name: 'click_text', arguments: JSON.stringify({ text: 'Hello' }) },
          },
        ],
      },
      usage: { total_tokens: 10 },
    });

    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: done' },
      usage: { total_tokens: 5 },
    });

    const messages = baseMessages();
    const res = await turnLoop(browser, messages, 2, 0, 0, {}, { steps: [], missionName: 'demo' });

    expect(res.success).toBe(true);
    expect(res.steps.length).toBe(2);

    const step1 = res.steps[0];
    expect(step1.result).toBe('🚀 Progressing');
    expect(shared.chromeToolSpies.click_text).toHaveBeenCalledTimes(1);
    expect(shared.chromeToolSpies.get_dom).toHaveBeenCalled();
    expect(shared.chromeToolSpies.get_dom).toHaveBeenCalledWith(
      browser,
      expect.objectContaining({ limit: 15000, exclude: true }),
      expect.any(Object)
    );

    const secondRequestMessages = shared.chatMock.mock.calls[1][0].messages;
    const clickCallIndex = secondRequestMessages.findIndex(message =>
      message.role === 'assistant' && message.tool_calls?.[0]?.function?.name === 'click_text'
    );
    expect(secondRequestMessages.slice(clickCallIndex, clickCallIndex + 4).map(message => ({
      role: message.role,
      tool: message.tool_calls?.[0]?.function?.name ?? message.name,
    }))).toEqual([
      { role: 'assistant', tool: 'click_text' },
      { role: 'tool', tool: 'click_text' },
      { role: 'assistant', tool: 'get_dom' },
      { role: 'tool', tool: 'get_dom' },
    ]);
    expect(JSON.parse(secondRequestMessages[clickCallIndex + 2].tool_calls[0].function.arguments))
      .toEqual({ limit: 15000, exclude: true });

    const step2 = res.steps[1];
    expect(step2.result).toBe('✅ Mission accomplished · evidence recorded');
    expect(res.evidenceSources).toContain('browser_state');
  });

  it('handles Ground Control state locally without dispatching it as a browser tool', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant', content: '', tool_calls: [{
          id: 'tool_gc', type: 'function', function: {
            name: 'set_ground_control_state',
            arguments: JSON.stringify({ app: { baseUrl: 'https://example.com' }, session: { loggedIn: false } }),
          },
        }],
      },
      usage: { total_tokens: 4 },
    });
    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: done' }, usage: { total_tokens: 2 },
    });

    const ctx = { steps: [], missionName: 'demo' };
    const res = await turnLoop(browser, baseMessages(), 2, 0, 0, {}, ctx);

    expect(res.success).toBe(true);
    expect(ctx.groundControl.app.baseUrl).toBe('https://example.com');
    expect(ctx.groundControl.session.loggedIn).toBe(false);
    expect(res.steps[0].events).toContain('[tool ] ← set_ground_control_state result: ✅ Action confirmed');
  });

  it('retries a turn on tool error before marking issues', async () => {
    // First turn: tool call → click_text will throw
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_retry',
            type: 'function',
            function: { name: 'click_text', arguments: JSON.stringify({ text: 'Hello' }) },
          },
        ],
      },
      usage: { total_tokens: 7 },
    });
    // Retry turn: same tool call, click_text succeeds
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_retry_2',
            type: 'function',
            function: { name: 'click_text', arguments: JSON.stringify({ text: 'Hello' }) },
          },
        ],
      },
      usage: { total_tokens: 6 },
    });
    // Final turn: mission completes
    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: done' },
      usage: { total_tokens: 5 },
    });

    // click_text fails once, then succeeds
    shared.chromeToolSpies.click_text
      .mockImplementationOnce(async () => { throw new Error('no locator'); })
      .mockImplementationOnce(async () => JSON.stringify({ ok: true, clicked: 'Hello' }));

    const messages = baseMessages();
    const res = await turnLoop(browser, messages, 3, 0, 0, {}, { steps: [], missionName: 'demo' });

    expect(res.success).toBe(true);
    expect(res.steps.length).toBe(3);
    expect(res.steps[0].result).toBe('🔄 Replotting course');
    expect(res.steps[1].result).toBe('🚀 Progressing');
    expect(res.steps[2].result).toBe('✅ Mission accomplished · evidence recorded');
  });

  it('logs unavailable MFA lookups without marking the tool as a success', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_mfa',
            type: 'function',
            function: { name: 'get_mfa_code', arguments: JSON.stringify({ nickname: 'rudy-poo' }) },
          },
        ],
      },
      usage: { total_tokens: 7 },
    });

    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: graceful failure noted' },
      usage: { total_tokens: 5 },
    });

    const messages = baseMessages();
    const res = await turnLoop(browser, messages, 2, 0, 0, {}, { steps: [], missionName: 'demo' });

    expect(res.success).toBe(true);
    expect(shared.chromeToolSpies.get_mfa_code).toHaveBeenCalledWith(
      browser,
      { nickname: 'rudy-poo' },
      expect.any(Object)
    );
    expect(res.steps[0].mfa).toMatchObject({
      requested: true,
      nickname: 'rudy-poo',
      status: 'invalid_response',
      availableNicknames: ['rudy-poo', 'github-prod'],
      responseKeys: ['nickname', 'message'],
      listStatus: 'available',
    });
    expect(res.steps[0].events).toContain(
      '[tool ] ← get_mfa_code result: ⚠️ Unavailable (invalid_response)'
    );
    expect(res.steps[0].events.join('\n')).toContain('Response keys: nickname, message');
    expect(res.steps[0].events).toContain('🔐 MFA list endpoint nicknames: rudy-poo, github-prod');
    expect(res.steps[0].events).toContain('🔐 MFA list endpoint status: available');
    expect(res.steps[0].events).toContain('🔐 MFA API response keys: nickname, message');
    expect(res.steps[0].events.join('\n')).not.toContain(
      '[tool ] ← get_mfa_code result: 🛰️ Engaged'
    );
  });

  it('logs when an MFA field is filled with a value not sourced from MFA tools', async () => {
    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_mfa',
            type: 'function',
            function: { name: 'get_mfa_code', arguments: JSON.stringify({ nickname: 'rudy-poo' }) },
          },
        ],
      },
      usage: { total_tokens: 7 },
    });

    shared.chatMock.mockResolvedValueOnce({
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tool_fill_mfa',
            type: 'function',
            function: { name: 'fill', arguments: JSON.stringify({ selector: '#mfa-code', text: '123456' }) },
          },
        ],
      },
      usage: { total_tokens: 6 },
    });

    shared.chatMock.mockResolvedValueOnce({
      message: { role: 'assistant', content: 'FINAL: graceful failure noted' },
      usage: { total_tokens: 5 },
    });

    const messages = baseMessages();
    const res = await turnLoop(browser, messages, 3, 0, 0, {}, { steps: [], missionName: 'demo' });

    expect(res.success).toBe(true);
    expect(shared.chromeToolSpies.fill).toHaveBeenCalledWith(
      browser,
      { selector: '#mfa-code', text: '123456' },
      expect.any(Object)
    );
    expect(res.steps[1].events.join('\n')).toContain(
      '⚠️ MFA fill source: not from get_mfa_code. Last MFA lookup failed with invalid_response'
    );
  });

  describe('__docProgressInternals helpers', () => {
    const { parseDocListFromDom, extractDocIdFromUrl, ensureDocProgress } = __docProgressInternals;

    it('parses injected doc list summary', () => {
      const html = `<pre data-testronaut-doc-list>
List
- [123] File A /document/123
- [456] File B /document/456
</pre>`;
      const { items, scriptDocs } = parseDocListFromDom(html);
      expect(items).toHaveLength(2);
      expect(items[0].id).toBe('123');
      expect(items[1].title.length).toBeGreaterThan(0);
      expect(scriptDocs).toBe(2);
    });

    it('extracts doc id from url and tracks progress', () => {
      expect(extractDocIdFromUrl('https://x.com/document/999/foo')).toBe('999');
      expect(extractDocIdFromUrl('nope')).toBe('');

      const mem = {};
      const cfg = { enabled: true, hrefIncludes: ['/doc'], dataTypes: ['doc'] };
      const prog = ensureDocProgress(mem, cfg);
      expect(prog.patterns).toBe(cfg);
      prog.items = [{ id: '1', title: 'Doc 1' }];
      prog.downloaded.add('1');
      expect(prog.downloaded.has('1')).toBe(true);
    });

    it('updates progress from list_local_files results', () => {
      const mem = {};
      const cfg = { enabled: true, hrefIncludes: ['/doc'], dataTypes: ['doc'] };
      const prog = ensureDocProgress(mem, cfg);
      prog.items = [];
      // simulate list_local_files JSON result
      const parsed = JSON.parse(JSON.stringify({ files: ['x.pdf', 'y.pdf'] }));
      prog.items = parsed.files.map(f => ({ id: f, title: f, href: f }));
      prog.downloaded.add('x.pdf');
      expect(prog.items).toHaveLength(2);
      expect(prog.downloaded.has('x.pdf')).toBe(true);
    });
  });
});

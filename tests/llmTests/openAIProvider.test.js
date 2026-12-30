// tests/llmTests/openAIProvider.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Hoisted shared so the mock factory can access/record state
const { shared } = vi.hoisted(() => ({
  shared: {
    ctorOpts: null,
    lastCreateArgs: null,
    // default response; tests can override
    responseFactory: () => ({
      choices: [{ message: { role: 'assistant', content: 'hello' } }],
      usage: { total_tokens: 321, prompt_tokens: 100, completion_tokens: 221 },
      headers: { 'x-ratelimit-limit-tokens': '90000' },
    }),
  },
}));

// Mock the OpenAI SDK surface we use
vi.mock('openai', () => {
  class FakeChatCompletions {
    create(args) {
      shared.lastCreateArgs = args;
      return shared.responseFactory();
    }
  }
  class FakeChat {
    constructor() {
      this.completions = new FakeChatCompletions();
    }
  }
  class OpenAI {
    constructor(opts) {
      shared.ctorOpts = opts;
      this.chat = new FakeChat();
    }
  }
  return { default: OpenAI };
});

// Import SUT after mocks
import { OpenAIProvider } from '../../llm/openAI/openaiProvider.js';

describe('OpenAIProvider', () => {
  beforeEach(() => {
    shared.ctorOpts = null;
    shared.lastCreateArgs = null;
    shared.responseFactory = () => ({
      choices: [{ message: { role: 'assistant', content: 'hello' } }],
      usage: { total_tokens: 321, prompt_tokens: 100, completion_tokens: 221 },
      headers: { 'x-ratelimit-limit-tokens': '90000' },
    });
  });

  it('retains resolved-model metadata without research request tracing', async () => {
    shared.responseFactory = () => ({ model: 'resolved-model', choices: [{message:{role:'assistant',content:'hello'}}], usage:{} });
    expect(await new OpenAIProvider({apiKey:'sk-test'}).chat({model:'requested-model',messages:[]})).toMatchObject({resolvedModel:'resolved-model'});
  });

  it('throws without apiKey', () => {
    expect(() => new OpenAIProvider({})).toThrow(/OPENAI_API_KEY/i);
  });

  it('passes apiKey to OpenAI constructor', () => {
    const p = new OpenAIProvider({ apiKey: 'sk-test-123' });
    expect(shared.ctorOpts).toEqual({ apiKey: 'sk-test-123' });
    expect(typeof p.chat).toBe('function');
  });

  it('calls chat.completions.create with model/messages/tools', async () => {
    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    const tools = [{ type: 'function', function: { name: 'doThing', parameters: { type: 'object' } } }];

    await prov.chat({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
      tools,
    });

    expect(shared.lastCreateArgs).toEqual({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
      tools,
    });
  });

  it.each(['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-luna'])(
    'sends %s function tools without a legacy reasoning override',
    async (model) => {
      const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
      const tools = [{ type: 'function', function: { name: 'doThing', parameters: { type: 'object' } } }];

      await prov.chat({ model, messages: [{ role: 'user', content: 'go' }], tools });

      expect(shared.lastCreateArgs).toMatchObject({ model, tools });
      expect(shared.lastCreateArgs).not.toHaveProperty('reasoning_effort');
    }
  );

  it.each(['gpt-6.1-terra', 'gpt-5.6', 'gpt-5.6-terra', 'gpt-5.6-luna'])(
    'uses the required non-reasoning mode for %s function tools in Chat Completions',
    async model => {
      const prov = new OpenAIProvider({ apiKey: 'sk-test' });
      const messages = [{ role: 'user', content: 'Call the test tool.' }];
      const tools = [{ type: 'function', function: { name: 'test', parameters: { type: 'object' } } }];
      await prov.chat({ model, messages, tools });
      expect(shared.lastCreateArgs).toEqual({ model, messages, tools, reasoning_effort: 'none' });
      await prov.chat({ model, messages, tools: [] });
      expect(shared.lastCreateArgs).not.toHaveProperty('reasoning_effort');
    }
  );

  it('does not add a reasoning override to GPT-6.2 requests without tools', async () => {
    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    await prov.chat({ model: 'gpt-6.2-astra', messages: [] });
    expect(shared.lastCreateArgs).not.toHaveProperty('reasoning_effort');
  });

  it('returns normalized message, usage, and headers', async () => {
    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    const { message, usage, headers } = await prov.chat({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'go' }],
    });

    expect(message).toEqual({ role: 'assistant', content: 'hello' });
    expect(usage.total_tokens).toBe(321);
    expect(usage.providerRaw).toEqual({ total_tokens: 321, prompt_tokens: 100, completion_tokens: 221 });
    expect(headers).toEqual({ 'x-ratelimit-limit-tokens': '90000' });
  });

  it('handles SDK variants with headers on response.response.headers', async () => {
    shared.responseFactory = () => ({
      choices: [{ message: { role: 'assistant', content: 'ok' } }],
      usage: { total_tokens: 11 },
      response: { headers: { 'x-ratelimit-limit-tokens': '12345' } },
    });

    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    const { headers } = await prov.chat({ model: 'gpt-4o', messages: [] });
    expect(headers).toEqual({ 'x-ratelimit-limit-tokens': '12345' });
  });

  it('uses the SDK raw response wrapper when withResponse is available', async () => {
    const rawHeaders = new Headers({ 'x-ratelimit-limit-tokens': '54321' });
    shared.responseFactory = () => ({
      withResponse: async () => ({
        data: {
          choices: [{ message: { role: 'assistant', content: 'wrapped' } }],
          usage: { total_tokens: 12 },
        },
        response: { headers: rawHeaders },
      }),
    });

    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    const result = await prov.chat({ model: 'gpt-4o', messages: [] });
    expect(result.message.content).toBe('wrapped');
    expect(result.usage.total_tokens).toBe(12);
    expect(result.headers).toBe(rawHeaders);
  });

  it('provides a default assistant message when choices are empty', async () => {
    shared.responseFactory = () => ({
      choices: [],
      usage: {},
      headers: {},
    });

    const prov = new OpenAIProvider({ apiKey: 'sk-abc' });
    const { message } = await prov.chat({ model: 'gpt-4o', messages: [] });
    expect(message).toEqual({ role: 'assistant', content: '' });
  });
});

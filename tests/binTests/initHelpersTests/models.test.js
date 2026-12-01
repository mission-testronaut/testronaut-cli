import { describe, it, expect } from 'vitest';
import { openAIModels, geminiModels, anthropicModels, isKnownModel, pickInitialIndex } from '../../../bin/initHelpers';

describe('model helpers', () => {
  it('lists known models', () => {
    expect(openAIModels()).toEqual(expect.arrayContaining([
      'gpt-6.2-astra',
      'gpt-6.2-sol',
      'gpt-6.1-terra',
      'gpt-6-luna',
    ]));
    expect(openAIModels()).toEqual(expect.arrayContaining([
      'gpt-5.6',
      'gpt-5.4-mini',
      'gpt-4.1',
      'gpt-4o',
      'o3',
    ]));
    expect(geminiModels()).toEqual(expect.arrayContaining([
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]));
    expect(geminiModels()).not.toContain('gemini-3.1-pro-preview');
    expect(geminiModels()).not.toContain('gemini-2.5-flash');
    expect(geminiModels()).toContain('gemini-2.5-flash-lite');
    expect(anthropicModels()).toContain('claude-sonnet-5-5');
    expect(anthropicModels()).toEqual(expect.arrayContaining([
      'claude-opus-5',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
    ]));
  });

  it('recognizes known models by provider', () => {
    expect(isKnownModel('openai', 'gpt-6.2-astra')).toBe(true);
    expect(isKnownModel('gemini', 'gpt-4.1-mini')).toBe(false);
    expect(isKnownModel('gemini', 'gemini-3.8-flash')).toBe(true);
    expect(isKnownModel('anthropic', 'claude-sonnet-5-5')).toBe(true);
  });

  it('picks initial index from list or fallback', () => {
    const list = ['a','b','c'];
    expect(pickInitialIndex(list, 'b', 'c')).toBe(1);
    expect(pickInitialIndex(list, 'z', 'c')).toBe(2);
    expect(pickInitialIndex(list, 'z', 'y')).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { classifyHumanAction, humanActionMetadata } from '../../core/humanAction.js';

describe('human action classification', () => {
  it('parses explicit handoff markers', () => {
    expect(classifyHumanAction('HUMAN_ACTION_REQUIRED[authentication]: Sign in to continue.')).toEqual({
      category: 'authentication', reason: 'Sign in to continue.', resumable: true,
    });
  });

  it('recognizes a Cloudflare block without treating ordinary failures as handoffs', () => {
    expect(classifyHumanAction('FAILURE: BLOCKED: Cloudflare says Sorry, you have been blocked.')).toMatchObject({ category: 'bot_check', resumable: true });
    expect(classifyHumanAction('FAILURE: BLOCKED: The receipt is expired.')).toBeNull();
  });

  it('describes storage-state resume support without claiming a live browser', () => {
    expect(humanActionMetadata('HUMAN_ACTION_REQUIRED[captcha]: Complete the check.', { storageStatePath: '/tmp/run.json' })).toMatchObject({
      category: 'captcha', resume: { available: true, strategy: 'playwright_storage_state', statePath: '/tmp/run.json' },
    });
  });
});

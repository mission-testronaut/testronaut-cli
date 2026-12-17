import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChromeBrowser } from '../../tools/chromeBrowser.js';

const files = [];

function statusFile() {
  const file = path.join(os.tmpdir(), `testronaut-browser-status-${process.pid}-${Date.now()}-${files.length}.json`);
  files.push(file);
  return file;
}

function fakeSession() {
  const browser = new EventEmitter();
  const context = new EventEmitter();
  context.storageState = vi.fn().mockResolvedValue(undefined);
  browser.close = vi.fn(async () => browser.emit('disconnected'));
  return { browser, context };
}

afterEach(() => {
  for (const file of files.splice(0)) fs.rmSync(file, { force: true });
});

describe('ChromeBrowser lifecycle status', () => {
  it('publishes availability and an unexpected remote disconnect atomically', () => {
    const file = statusFile();
    const session = fakeSession();
    const chrome = new ChromeBrowser({ browserStatusPath: file, browserStatusHeartbeatMs: 60_000 });
    Object.assign(chrome, session);

    chrome._installBrowserLifecycleListeners();
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ status: 'available', expected: false });

    session.browser.emit('disconnected');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      status: 'closed', reason: 'browser_disconnected', expected: false,
    });
    expect(fs.readdirSync(path.dirname(file)).filter(name => name.startsWith(path.basename(file) + '.'))).toEqual([]);
  });

  it('marks an intentional close as expected', async () => {
    const file = statusFile();
    const session = fakeSession();
    const chrome = new ChromeBrowser({ browserStatusPath: file, browserStatusHeartbeatMs: 60_000 });
    Object.assign(chrome, session);
    chrome._installBrowserLifecycleListeners();

    await chrome.close();

    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      status: 'closed', reason: 'intentional_close', expected: true,
    });
  });

  it('does nothing when no status path is configured', () => {
    const chrome = new ChromeBrowser();
    expect(chrome._publishBrowserStatus('available')).toBeNull();
  });
});

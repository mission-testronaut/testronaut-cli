import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { chromium } from 'playwright';
import { browserPermission } from '../../tools/browserPermission.js';
import { CHROME_TOOL_MAP } from '../../tools/chromeBrowser.js';

describe('native browser permissions', () => {
  let browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: process.env.TESTRONAUT_TEST_HEADED !== '1' }); });
  afterAll(async () => { await browser?.close(); });

  async function fixture() {
    const context = await browser.newContext();
    await context.route('https://*.example.test/**', route => route.fulfill({ contentType: 'text/html', body: `<button>Use my location</button><script>
      window.locationResult = null;
      document.querySelector('button').onclick = () => navigator.geolocation.getCurrentPosition(
        () => { window.locationResult = 'unexpected grant'; },
        error => { window.locationResult = error.code; }, {timeout:5000});
    </script>` }));
    const page = await context.newPage();
    await page.goto('https://shop.example.test/survey');
    return { page, context };
  }

  it('inspects permission state without changing the decision', async () => {
    const fixtureBrowser = await fixture();
    try {
      const result = await CHROME_TOOL_MAP.browser_permission(fixtureBrowser, { permission: 'geolocation', action: 'inspect' });
      expect(result).toMatchObject({ ok: true, origin: 'https://shop.example.test', state: 'prompt' });
      expect(await fixtureBrowser.page.evaluate(async () => (await navigator.permissions.query({ name: 'geolocation' })).state)).toBe('prompt');
    } finally { await fixtureBrowser.context.close(); }
  });

  it('clears an open geolocation prompt with an authorized reload and preserves other permissions', async () => {
    const fixtureBrowser = await fixture();
    try {
      await browserPermission(fixtureBrowser, { permission: 'notifications', action: 'allow' });
      await fixtureBrowser.page.click('button');
      await fixtureBrowser.page.waitForTimeout(50);
      // Headless shell automatically declines unconfigured permission prompts.
      // The headed run verifies resolution of an actual waiting Chrome prompt.
      if (process.env.TESTRONAUT_TEST_HEADED === '1') expect(await fixtureBrowser.page.evaluate(() => window.locationResult)).toBe(null);
      expect(await browserPermission(fixtureBrowser, { permission: 'geolocation', action: 'deny', reload: true })).toMatchObject({ state: 'denied', reloaded: true });
      await fixtureBrowser.page.click('button');
      await fixtureBrowser.page.waitForFunction(() => window.locationResult !== null);
      expect(await fixtureBrowser.page.evaluate(() => window.locationResult)).toBe(1);
      expect(await browserPermission(fixtureBrowser, { permission: 'notifications', action: 'inspect' })).toMatchObject({ state: 'granted' });
    } finally { await fixtureBrowser.context.close(); }
  }, 15000);

  it('supplies explicit test coordinates when allowing location access', async () => {
    const fixtureBrowser = await fixture();
    try {
      const geolocation = { latitude: 51.05, longitude: -114.07, accuracy: 15 };
      const result = await browserPermission(fixtureBrowser, { permission: 'geolocation', action: 'allow', geolocation });
      expect(result).toMatchObject({ state: 'granted', geolocation, geolocationScope: 'browser_context' });
      const position = await fixtureBrowser.page.evaluate(() => new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }), reject);
      }));
      expect(position).toEqual({ latitude: 51.05, longitude: -114.07 });
    } finally { await fixtureBrowser.context.close(); }
  });

  it('resets only the selected origin and permission and isolates other browser contexts', async () => {
    const first = await fixture();
    const isolated = await fixture();
    try {
      await browserPermission(first, { permission: 'notifications', action: 'allow' });
      expect(await browserPermission(isolated, { permission: 'notifications', action: 'inspect' })).toMatchObject({ state: 'prompt' });
      await browserPermission(isolated, { permission: 'notifications', action: 'deny' });
      expect(await browserPermission(first, { permission: 'notifications', action: 'inspect' })).toMatchObject({ state: 'granted' });
      await first.page.goto('https://other.example.test/');
      await browserPermission(first, { permission: 'notifications', action: 'deny' });
      await browserPermission(first, { permission: 'camera', action: 'allow' });
      expect(await browserPermission(first, { permission: 'notifications', action: 'reset' })).toMatchObject({ state: 'prompt' });
      expect(await browserPermission(first, { permission: 'camera', action: 'inspect' })).toMatchObject({ state: 'granted' });
      await first.page.goto('https://shop.example.test/');
      expect(await browserPermission(first, { permission: 'notifications', action: 'inspect' })).toMatchObject({ state: 'granted' });
      expect(await browserPermission(first, { permission: 'microphone', action: 'deny' })).toMatchObject({ state: 'denied' });
      const replacement = await first.context.newPage();
      await replacement.goto('https://shop.example.test/');
      await first.page.close();
      first.page = replacement;
      expect(await browserPermission(first, { permission: 'notifications', action: 'inspect' })).toMatchObject({ state: 'granted' });
    } finally { await first.context.close(); await isolated.context.close(); }
  });
});

describe('browser permission validation and hosted contexts', () => {
  it('handles the default hosted context without a context ID, and always supplies an origin', async () => {
    const pageSession = { send: vi.fn(async () => ({ targetInfo: {} })), detach: vi.fn(async () => {}) };
    const session = { send: vi.fn(async () => ({})), detach: vi.fn(async () => {}) };
    const context = { newCDPSession: async () => pageSession, browser: () => ({ newBrowserCDPSession: async () => session }), once: vi.fn() };
    const page = { isClosed: () => false, url: () => 'https://shop.example.test/survey', evaluate: vi.fn().mockResolvedValueOnce('prompt').mockResolvedValueOnce('denied'), context: () => context };
    await browserPermission({ page }, { permission: 'geolocation', action: 'deny' });
    expect(session.send).toHaveBeenCalledWith('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin: 'https://shop.example.test' });
    expect(pageSession.detach).toHaveBeenCalledOnce();
    expect(session.detach).not.toHaveBeenCalled();
    await context.once.mock.calls[0][1]();
    expect(session.detach).toHaveBeenCalledOnce();
  });

  it('rejects unsafe or unspecified coordinates, unsupported permissions, and non-site pages', async () => {
    await expect(browserPermission({}, { permission: 'geolocation', action: 'allow' })).rejects.toThrow('explicit test coordinates');
    await expect(browserPermission({}, { permission: 'geolocation', action: 'allow', geolocation: { latitude: 91, longitude: 0 } })).rejects.toThrow('explicit test coordinates');
    await expect(browserPermission({}, { permission: 'notifications', action: 'allow', geolocation: { latitude: 0, longitude: 0 } })).rejects.toThrow('only supported');
    await expect(browserPermission({}, { permission: 'unknown', action: 'allow' })).rejects.toThrow('Unsupported');
    await expect(browserPermission({}, { permission: 'camera', action: 'unknown' })).rejects.toThrow('Unsupported');
    await expect(browserPermission({}, { permission: 'camera', action: 'inspect', reload: true })).rejects.toThrow('reload requires');
    await expect(browserPermission({}, { permission: 'camera', action: 'deny', reload: 'true' })).rejects.toThrow('reload requires');
    const page = { isClosed: () => false, url: () => 'about:blank' };
    await expect(browserPermission({ page }, { permission: 'geolocation', action: 'deny' })).rejects.toThrow('Navigate to the mission site');
  });

  it('reports failure if Chrome rejects the permission change', async () => {
    const session = { send: vi.fn().mockResolvedValueOnce({ targetInfo: { browserContextId: 'isolated' } }).mockRejectedValueOnce(new Error('CDP denied')), detach: vi.fn(async () => {}) };
    const context = { newCDPSession: async () => session, browser: () => ({ newBrowserCDPSession: async () => session }), once: vi.fn() };
    const page = { isClosed: () => false, url: () => 'https://shop.example.test', evaluate: async () => 'prompt', context: () => context };
    await expect(browserPermission({ page }, { permission: 'notifications', action: 'deny' })).rejects.toThrow('CDP denied');
    expect(session.detach).toHaveBeenCalledOnce();
  });

  it('does not report success when the resulting permission state differs', async () => {
    const pageSession = { send: vi.fn(async () => ({ targetInfo: {} })), detach: vi.fn(async () => {}) };
    const session = { send: vi.fn(async () => ({})), detach: vi.fn(async () => {}) };
    const context = { newCDPSession: async () => pageSession, browser: () => ({ newBrowserCDPSession: async () => session }), once: vi.fn() };
    const page = { isClosed: () => false, url: () => 'https://shop.example.test', evaluate: async () => 'prompt', context: () => context, reload: vi.fn() };
    await expect(browserPermission({ page }, { permission: 'notifications', action: 'deny' })).rejects.toThrow('Browser permission was not confirmed');
    expect(page.reload).not.toHaveBeenCalled();
  });
});

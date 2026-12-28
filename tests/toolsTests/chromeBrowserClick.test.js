import { describe, expect, it, vi } from 'vitest';
import { chromium } from 'playwright';
import { ChromeBrowser } from '../../tools/chromeBrowser.js';

function fixture(startUrl, endUrl = startUrl) {
  let clicked = false;
  const locator = {
    scrollIntoViewIfNeeded: vi.fn().mockResolvedValue(),
    waitFor: vi.fn().mockResolvedValue(),
    evaluateHandle: vi.fn().mockResolvedValue({ asElement: () => null, dispose: vi.fn() }),
    evaluate: vi.fn(async () => { if (clicked) throw new Error('element detached'); return '<button>Remove</button>'; }),
    click: vi.fn(async () => { clicked = true; }),
  };
  const browser = new ChromeBrowser();
  browser.page = { url: () => clicked ? endUrl : startUrl, waitForLoadState: vi.fn().mockResolvedValue(), waitForTimeout: vi.fn().mockResolvedValue() };
  browser._buildClickCandidates = () => [() => locator];
  browser._waitEnabled = async () => true;
  browser._isClickable = async () => true;
  browser._waitPastTransientUrls = vi.fn().mockResolvedValue();
  browser._waitLoaderGone = vi.fn().mockResolvedValue();
  return { browser, locator };
}

describe('ChromeBrowser.click stabilization and evidence', () => {
  it('captures a removed element before clicking and does not require in-page URL changes', async () => {
    const { browser, locator } = fixture('https://example.test/tasks');
    await expect(browser.click({ selector: '#remove' })).resolves.toBe('clicked <button>Remove</button>');
    expect(locator.evaluate).toHaveBeenCalledOnce();
    expect(browser._waitPastTransientUrls).not.toHaveBeenCalled();
    expect(browser._waitLoaderGone).toHaveBeenCalledOnce();
  });

  it('uses the URL before the click when navigation has occurred', async () => {
    const { browser } = fixture('https://example.test/tasks?page=1', 'https://example.test/tasks?page=2');
    await browser.click({ selector: '#next' });
    expect(browser._waitPastTransientUrls).toHaveBeenCalledWith(expect.objectContaining({ urlChangedFrom: 'https://example.test/tasks?page=1' }));
  });

  it('still waits for transient routes even without an immediate URL change', async () => {
    const { browser } = fixture('https://example.test/processing');
    await browser.click({ selector: '#continue' });
    expect(browser._waitPastTransientUrls).toHaveBeenCalledWith(expect.objectContaining({ urlChangedFrom: undefined }));
  });
});

describe('self-removing click in Chromium', () => {
  it('returns evidence promptly after the selected button disappears', async () => {
    const actual = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    try {
      const page = await actual.newPage();
      await page.setContent('<button id="remove" onclick="this.remove()">Remove</button>');
      const browser = new ChromeBrowser();
      browser.page = page;
      const started = Date.now();
      const result = await browser.click({ selector: '#remove' });
      expect(result).toContain('id="remove"');
      expect(await page.locator('#remove').count()).toBe(0);
      expect(Date.now() - started).toBeLessThan(5000);
    } finally { await actual.close(); }
  }, 10000);
});

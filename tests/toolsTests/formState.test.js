import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { ChromeBrowser } from '../../tools/chromeBrowser.js';

describe('live survey radio controls', () => {
  let browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
  afterAll(async () => { await browser?.close(); });

  it('checks an option row, preserves other groups, and exposes live checked state', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(`<form>
        <fieldset><legend>Cashier</legend>
          <div><input type="radio" name="cashier" value="7" required><span>7</span><button type="button">Help</button></div>
          <div><input type="radio" name="cashier" value="8"><span>8</span></div>
        </fieldset>
        <fieldset><legend>Service</legend><div><input type="radio" name="service" value="6" required><span>6</span></div></fieldset>
        <textarea>Initial</textarea><select><option>Old</option><option>New</option></select>
      </form>`);
      const tool = Object.create(ChromeBrowser.prototype);
      Object.assign(tool, { page, context: null, domListLimit: 20, debugEnabled: false });
      await tool.click_text({ text: 'Help' });
      expect(await page.locator('[name=cashier][value="7"]').isChecked()).toBe(false);
      await tool.click_text({ text: '7' });
      expect(await page.locator('[name=cashier][value="7"]').isChecked()).toBe(true);
      expect(await page.locator('[name=service]').isChecked()).toBe(false);
      await tool.click_text({ text: '6' });
      await page.locator('textarea').fill('Updated');
      await page.locator('select').selectOption({ label: 'New' });
      const dom = await tool.get_dom({ loadState: 'domcontentloaded' });
      expect(dom).toMatch(/name="cashier"[^>]*value="7"[^>]*checked/);
      expect(dom).toMatch(/name="service"[^>]*checked/);
      expect(dom).toContain('data-testronaut-checked="false"');
      expect(dom).toContain('required');
      expect(dom).toContain('>Updated</textarea>');
      expect(dom).toContain('<option selected="">New</option>');
      // Re-selecting an already checked answer must not clear it.
      await tool.click_text({ text: '7' });
      expect(await page.locator('[name=cashier][value="7"]').isChecked()).toBe(true);
    } finally { await page.close(); }
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { selectOption } from '../../tools/selectOption.js';

describe('native dropdown selection', () => {
  let browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
  afterAll(async () => { await browser?.close(); });

  it('fires change handlers and waits for asynchronously populated dependent options', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(`<select id="province"><option value="">Choose</option><option value="AB">Alberta</option></select>
        <select id="store"><option value="">Choose</option></select>
        <script>document.querySelector('#province').onchange = () => setTimeout(() => {
          document.querySelector('#store').innerHTML = '<option value="S06629">Hunterhorn</option>';
        }, 50);</script>`);
      expect(await selectOption({ page }, { selector: '#province', label: 'Alberta' })).toMatchObject({ value: 'AB' });
      expect(await selectOption({ page }, { selector: '#store', value: 'S06629' })).toMatchObject({ value: 'S06629', options: [{ label: 'Hunterhorn', value: 'S06629' }] });
    } finally { await page.close(); }
  });

  it('supports frame scoping and rejects ambiguous, missing, or reset selections', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(`<select><option>Good</option></select><select><option>Good</option></select>
        <iframe srcdoc='<select id="rating"><option value="">Choose</option><option value="good">Good</option></select>'></iframe>`);
      await expect(selectOption({ page }, { selector: 'select', label: 'Good' })).rejects.toThrow('ambiguous');
      expect(await selectOption({ page }, { frame: 'iframe', selector: '#rating', label: 'Good' })).toMatchObject({ value: 'good' });
      await expect(selectOption({ page }, { frame: 'iframe', selector: '#rating', label: 'Missing', timeoutMs: 100 })).rejects.toThrow();
      await page.setContent(`<select id="reset" onchange="this.value='' "><option value="">Choose</option><option value="good">Good</option></select>`);
      await expect(selectOption({ page }, { selector: '#reset', value: 'good' })).rejects.toThrow('did not persist');
    } finally { await page.close(); }
  });

  it('requires exactly one label or value', async () => {
    await expect(selectOption({}, { selector: '#rating' })).rejects.toThrow('exactly one');
    await expect(selectOption({}, { selector: '#rating', label: 'Good', value: 'good' })).rejects.toThrow('exactly one');
  });
});

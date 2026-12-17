// Run with: xvfb-run -a node tests/fixtures/verify-local-handoff.mjs
// Synthetic checkpoint only; no external site or model credentials required.
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { chromium } from 'playwright';
import { LocalHumanControl } from '../../core/localHumanControl.js';

const browser = await chromium.launch({ headless: false });
const input = new PassThrough();
const output = new PassThrough();
const controller = new LocalHumanControl({ input, output, timeoutSeconds: 10 });
controller.start();
try {
  const page = await browser.newPage();
  await page.route('http://fixture.test/', route => route.fulfill({ contentType: 'text/html', body: `<h1>Human handoff fixture</h1><button onclick="sessionStorage.setItem('humanCompleted', 'yes');this.textContent='Completed'">Complete checkpoint</button>` }));
  await page.goto('http://fixture.test/');
  await page.evaluate(() => localStorage.setItem('sessionMarker', 'same-browser'));
  const waiting = controller.checkpoint({ category: 'verification', reason: 'Complete the synthetic checkpoint.' });
  assert.equal(controller.state, 'paused');
  // Simulate the human operating the existing headed browser.
  await page.getByRole('button', { name: 'Complete checkpoint' }).click();
  assert.equal(controller.state, 'paused', 'Page interaction must not hand control back');
  input.write('resume\n');
  await waiting;
  assert.equal(await page.evaluate(() => sessionStorage.getItem('humanCompleted')), 'yes');
  assert.equal(await page.evaluate(() => localStorage.getItem('sessionMarker')), 'same-browser');
  assert.equal(controller.history[0].outcome, 'returned');
  console.log('PASS: same headed browser retained state; page interaction required explicit handback.');
} finally {
  controller.close();
  await browser.close();
}

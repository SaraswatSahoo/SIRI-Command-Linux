/* eslint-env node */
/* global console */
import { chromium } from 'playwright';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle' }).catch(console.error);
  console.log('Navigated!');
  await browser.close();
})();

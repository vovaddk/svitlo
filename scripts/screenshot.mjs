// Takes README screenshots of a running server.
// Usage: node scripts/screenshot.mjs <url> <out.png> [width=1440] [height=900] [--full] [--click=<text>]
import { chromium } from '@playwright/test';

const [url, out, width = '1440', height = '900', ...flags] = process.argv.slice(2);
if (!url || !out) {
  console.error(
    'Usage: node scripts/screenshot.mjs <url> <out.png> [width] [height] [--full] [--click=text]',
  );
  process.exit(1);
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  viewport: { width: Number(width), height: Number(height) },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
});
await page.goto(url, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);

for (const flag of flags) {
  if (flag.startsWith('--click=')) {
    await page
      .getByRole('button', { name: flag.slice(8) })
      .first()
      .click();
    await page.waitForTimeout(400);
  }
}

await page.screenshot({ path: out, fullPage: flags.includes('--full') });
await browser.close();
console.log(`saved ${out}`);

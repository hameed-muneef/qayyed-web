/** The cashbook form: the refusal that guards the reserved opening-balance category. */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const PORT = 4178;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
try {
  for (const [book, scale] of [
    ['business', 1],
    ['personal', 2],
  ]) {
    const page = await browser.newPage({ viewport: { width: 360, height: 900 }, deviceScaleFactor: 2 });
    await page.addInitScript(
      (payload) => {
        const put = (key, data) => localStorage.setItem(key, JSON.stringify({ v: 1, data }));
        put('qy.business.debts.parties', [
          {
            id: 'p1',
            name: 'سالم',
            phone: null,
            isCustomer: true,
            isSupplier: false,
            archivedAt: null,
            createdAt: 1,
          },
        ]);
        put('qy.settings.prefs', {
          mode: payload.book,
          fontScale: payload.scale,
          reminder: { enabled: true, time: '08:00' },
          pin: null,
        });
        localStorage.setItem('qy.prefs.theme', 'light');
      },
      { book, scale },
    );
    await page.goto(`http://localhost:${PORT}/#/cashbook`, { waitUntil: 'networkidle' });
    await page.getByTestId('cashbook-kind-expense').click();
    await page.getByTestId('cashbook-amount').fill('1200');
    await page.getByTestId('cashbook-category').fill('رصيد افتتاحي');
    await page.getByTestId('cashbook-save').click();
    await page.waitForTimeout(200);
    // The whole screen, not one element: the bar and the labels are part of what is being checked.
    await page.screenshot({ path: `/tmp/shots/cash-${book}-${scale}x.png`, fullPage: true });
    console.log(book, scale, await page.getByTestId('cashbook-error').innerText());
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}

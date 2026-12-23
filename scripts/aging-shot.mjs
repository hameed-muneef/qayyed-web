/** Screenshot the debt-age card alone, at 1x and 2x, with debts spread across every bucket. */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = 4174;
const BASE = `http://localhost:${PORT}`;

const party = (id, name) => ({
  id,
  name,
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1000,
});
const parties = [
  party('p1', 'بقانة البركة'),
  party('p2', 'محمد السيد'),
  party('p3', 'مؤسسة النور'),
  party('p4', 'أحمد علي'),
  party('p5', 'سالم الحاج'),
];
const entry = (id, n, partyId, amountMinor, entryDate, dueDate, currency = 'YER') => ({
  id,
  reference: `D-00000${n}`,
  type: 'DEBT',
  partyId,
  side: 'RECEIVABLE',
  currency,
  amountMinor,
  entryDate,
  dueDate,
  description: null,
  createdAt: 2000 + n,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'owner',
  purpose: '',
});
const entries = [
  entry('e1', 1, 'p1', 1200000, '2026-11-01', '2026-11-10'), // 43 days
  entry('e2', 2, 'p2', 800000, '2026-12-05', null), // 18 days
  entry('e3', 3, 'p3', 2400000, '2026-10-01', '2026-10-10'), // 74 days
  entry('e4', 4, 'p4', 600000, '2026-06-01', null), // 205 days
  entry('e5', 5, 'p5', 450000, '2026-12-20', '2026-12-20'), // 3 days
  entry('e6', 6, 'p1', 250000, '2026-13-45', null), // unreadable date
];

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch();
try {
  for (const book of ['business', 'personal']) {
    for (const scale of ['1x', '2x']) {
      const page = await browser.newPage({ viewport: { width: 360, height: 1600 }, deviceScaleFactor: 2 });
      await page.addInitScript(
        (payload) => {
          const put = (key, data) => localStorage.setItem(key, JSON.stringify({ v: 1, data }));
          for (const each of ['business', 'personal']) {
            put(`qy.${each}.debts.parties`, payload.parties);
            put(`qy.${each}.debts.entries`, payload.entries);
            put(`qy.${each}.debts.allocations`, []);
            put(`qy.${each}.debts.audit`, []);
            put(`qy.${each}.debts.counters`, { entry: 7 });
            put(`qy.${each}.cashbook.entries`, []);
          }
          localStorage.setItem('qy.prefs.theme', 'light');
          put('qy.settings.prefs', {
            mode: payload.book,
            fontScale: payload.scale,
            reminder: { enabled: true, time: '20:00' },
            pin: null,
          });
        },
        { parties, entries, book, scale: Number(scale.replace('x', '')) },
      );
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await page.evaluate((s) => document.documentElement.setAttribute('data-font-scale', s), scale);
      await page.waitForTimeout(300);
      const card = page.getByTestId('home-aging');
      await card.screenshot({ path: `/tmp/shots/aging-${book}-${scale}.png` });
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="aging-row"] *')]
          .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 1)
          .map((node) => node.textContent?.slice(0, 30)),
      );
      console.log(book, scale, 'multi-rect:', JSON.stringify(overflow));
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}

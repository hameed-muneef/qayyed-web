/**
 * Screenshots of the app at the size a thumb meets it: 360x800, light and dark, at the normal root font
 * size and at double it. A demo book is seeded into localStorage first, because a screen with no data
 * shows an empty state and proves nothing about its cards.
 *
 * Usage: node scripts/shots.mjs [outDir] [routeFilter]
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const outDir = resolve(process.argv[2] ?? '/tmp/shots');
const only = process.argv[3] ?? '';
const PORT = 4173;
const BASE = `http://localhost:${PORT}`;

const parties = [
  {
    id: 'p1',
    name: 'بقانة البركة',
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1000,
  },
  {
    id: 'p2',
    name: 'محمد السيد',
    phone: '01001234567',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1001,
  },
  {
    id: 'p3',
    name: 'مؤسسة النور',
    phone: null,
    isCustomer: false,
    isSupplier: true,
    archivedAt: null,
    createdAt: 1002,
  },
  {
    id: 'p4',
    name: 'أحمد علي',
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1003,
  },
];

const entries = [
  {
    id: 'e1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 12000000,
    entryDate: '2026-11-05',
    dueDate: '2026-12-01',
    description: 'بضاعة آجلة',
    createdAt: 2001,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
  {
    id: 'e2',
    reference: 'P-000002',
    type: 'PAYMENT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 4000000,
    entryDate: '2026-11-20',
    dueDate: null,
    description: null,
    createdAt: 2002,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
  {
    id: 'e3',
    reference: 'D-000003',
    type: 'DEBT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 3500000,
    entryDate: '2026-12-10',
    dueDate: '2026-12-28',
    description: 'طلبية',
    createdAt: 2003,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
  {
    id: 'e4',
    reference: 'D-000004',
    type: 'DEBT',
    partyId: 'p3',
    side: 'PAYABLE',
    currency: 'YER',
    amountMinor: 8000000,
    entryDate: '2026-12-05',
    dueDate: '2026-12-30',
    description: 'توريد',
    createdAt: 2004,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
  {
    id: 'e5',
    reference: 'D-000005',
    type: 'DEBT',
    partyId: 'p4',
    side: 'RECEIVABLE',
    currency: 'USD',
    amountMinor: 45000,
    entryDate: '2026-12-15',
    dueDate: null,
    description: 'شحنة',
    createdAt: 2005,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
  {
    id: 'e6',
    reference: 'P-000006',
    type: 'PAYMENT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 1500000,
    entryDate: '2026-12-20',
    dueDate: null,
    description: null,
    createdAt: 2006,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
  },
];

const budgets = [
  {
    id: 'b1',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [
      { category: 'بضاعة', budgetedMinor: 5000000, responsible: 'حامد', partyId: null },
      { category: 'إيجار', budgetedMinor: 1500000, responsible: '', partyId: null },
      { category: 'مواصلات', budgetedMinor: 500000, responsible: '', partyId: null },
    ],
  },
];

const allocations = [
  {
    id: 'a1',
    paymentEntryId: 'e2',
    debtEntryId: 'e1',
    amountMinor: 4000000,
    createdAt: 3001,
    voidedAt: null,
    origin: 'manual',
  },
];

async function seed(page, theme) {
  await page.addInitScript(
    (payload) => {
      const put = (key, data) => localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.debts.parties', payload.parties);
      put('qy.debts.entries', payload.entries);
      put('qy.debts.allocations', payload.allocations);
      put('qy.debts.audit', []);
      put('qy.debts.counters', { entry: 6 });
      put('qy.budgets.books', payload.budgets);
      localStorage.setItem('qy.prefs.theme', payload.theme);
      document.documentElement.setAttribute('data-theme', payload.theme);
    },
    { parties, entries, allocations, budgets, theme },
  );
}

const shots = [
  { name: 'home', route: '/' },
  { name: 'cashbook', route: '/cashbook' },
  { name: 'budgets', route: '/budgets' },
  { name: 'debts', route: '/debts' },
  {
    name: 'statement',
    route: '/debts',
    act: async (page) => {
      await page.getByText('بقانة البركة').first().click();
      await page.waitForTimeout(400);
    },
  },
];

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: process.cwd(),
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark']) {
    for (const scale of [1, 2]) {
      const ctx = await browser.newContext({
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 2,
        locale: 'ar-EG',
      });
      const page = await ctx.newPage();
      await seed(page, theme);
      for (const shot of shots) {
        if (only !== '' && !shot.name.includes(only)) continue;
        await page.goto(BASE + '/#' + shot.route);
        await page.waitForTimeout(600);
        if (scale !== 1) {
          await page.addStyleTag({ content: `html{font-size:${16 * scale}px}` });
          await page.waitForTimeout(250);
        }
        if (shot.act !== undefined) await shot.act(page);
        // A fixed bar lands in the middle of a full-page capture. Pin it to the bottom of the document so the
        // picture shows what a person sees, with the bar where it belongs.
        // Grow the viewport to the whole document and shoot that: a full-page capture leaves a fixed bar
        // floating where the first screen ended, and this way the picture is exactly what a person scrolls.
        const box = await page.evaluate(() => ({
          w: document.documentElement.scrollWidth,
          h: document.documentElement.scrollHeight,
        }));
        await page.setViewportSize({ width: 360, height: Math.min(box.h, 8000) });
        await page.waitForTimeout(200);
        mkdirSync(outDir, { recursive: true });
        const file = `${outDir}/${shot.name}-${theme}-${scale}x.png`;
        await page.screenshot({ path: file });
        console.log(`${file}  ${box.w}x${box.h}`);
        if (scale !== 1) {
          await page.addStyleTag({ content: 'html{font-size:16px}' });
        }
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}

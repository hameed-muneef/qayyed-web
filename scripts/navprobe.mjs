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

/** Cash rows for the demo book, matching the budget's categories so the spent figures are real. */
const cash = [
  {
    id: 'c1',
    kind: 'EXPENSE',
    category: 'بضاعة',
    currency: 'YER',
    amountMinor: 1500000,
    dateIso: '2026-12-18',
    note: null,
    cancelled: false,
    cancelledAt: null,
    party: null,
  },
  {
    id: 'c2',
    kind: 'EXPENSE',
    category: 'إيجار',
    currency: 'YER',
    amountMinor: 900000,
    dateIso: '2026-12-05',
    note: null,
    cancelled: false,
    cancelledAt: null,
    party: null,
  },
  {
    id: 'c3',
    kind: 'INCOME',
    category: 'مبيعات نقدية',
    currency: 'YER',
    amountMinor: 4200000,
    dateIso: '2026-12-10',
    note: null,
    cancelled: false,
    cancelledAt: null,
    party: null,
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

async function seed(page, theme, book = 'business') {
  await page.addInitScript(
    (payload) => {
      const put = (key, data) => localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      // The two books are isolated in storage, so the demo book is seeded under the book that is open.
      // Both books hold the demo rows, so a shot only chooses which one is open.
      for (const each of ['business', 'personal']) {
        put(`qy.${each}.debts.parties`, payload.parties);
        put(`qy.${each}.debts.entries`, payload.entries);
        put(`qy.${each}.debts.allocations`, payload.allocations);
        put(`qy.${each}.debts.audit`, []);
        put(`qy.${each}.debts.counters`, { entry: 6 });
        put(`qy.${each}.budgets.books`, payload.budgets);
        put(`qy.${each}.cashbook.entries`, payload.cash);
      }
      localStorage.setItem('qy.prefs.theme', payload.theme);
      document.documentElement.setAttribute('data-theme', payload.theme);
    },
    { parties, entries, allocations, budgets, cash, theme, book },
  );
}

const shots = [
  { name: 'home', route: '/' },
  { name: 'home-personal', route: '/', book: 'personal' },
  { name: 'debts-personal', route: '/debts', book: 'personal' },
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


const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
try {
  for (const book of ['business', 'personal']) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36' });
    const page = await ctx.newPage();
    await seed(page, 'light');
    await page.goto(BASE + '/#/');
    await page.waitForTimeout(300);
    await page.evaluate((b) => localStorage.setItem('qy.settings.prefs', JSON.stringify({ v: 1, data: { mode: b, fontScale: 1, reminder: { enabled: true, time: '08:00' }, pin: null } })), book);
    await page.reload();
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: 'html{font-size:32px}' });
    await page.waitForTimeout(400);
    const probe0 = await page.evaluate(() => {
      const nav = document.querySelector('.qy-nav');
      const cs = getComputedStyle(nav);
      return { pos: cs.position, compact: nav.getAttribute('data-compact'), w: Math.round(nav.getBoundingClientRect().width), ih: innerHeight, iw: innerWidth, docH: document.documentElement.scrollHeight, itemW: Math.round(nav.querySelector('a').getBoundingClientRect().width), pillW: Math.round(nav.querySelector('.qy-nav__pill').getBoundingClientRect().width) };
    });
    console.log(book, 'NAVPOS2X', JSON.stringify(probe0));
    const wide = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.width > 361) out.push({ tag: el.tagName, cls: String(el.className).slice(0, 26), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), t: (el.textContent || '').trim().slice(0, 14) });
      }
      return out.slice(0, 10);
    });
    console.log(book, 'WIDE', JSON.stringify(wide));
    const hit = await page.evaluate(() => {
      const nav = document.querySelector('.qy-nav');
      const link = [...nav.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').includes('settings'));
      const r = link.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { rect: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width) }, hit: el ? el.tagName + '.' + String(el.className).slice(0, 24) : null, inNav: el ? !!el.closest('.qy-nav') : false };
    });
    console.log(book, 'HIT', JSON.stringify(hit));
    const nav = page.getByRole('navigation');
    for (const label of ['الرئيسية', 'الصندوق', 'الميزانيات', 'الديون', 'الإعدادات']) {
      const count = await nav.getByRole('link', { name: label }).count();
      console.log(book, 'label', label, 'count', count);
    }
    try {
      await nav.getByRole('link', { name: 'الإعدادات' }).click({ timeout: 6000 });
      await page.waitForTimeout(600);
      console.log(book, 'hash', await page.evaluate(() => location.hash), 'theme-card', await page.locator('[data-testid="theme-card"]').count(), 'visible', await page.locator('[data-testid="theme-card"]').isVisible().catch(() => 'err'), 'body', (await page.evaluate(() => document.body.innerText.slice(0, 120))).replace(/\n/g, ' / '));
    } catch (error) {
      console.log(book, 'role click failed:', String(error).split('\n').slice(0, 14).join(' | '));
    }
    await ctx.close();
  }
} finally { await browser.close(); server.kill(); }

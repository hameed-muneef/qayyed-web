import { test, type Page } from './fixtures';

// The page renders come out at true 2x: the label text is small, and 1.5x leaves one word heavier than its neighbour.
test.use({ deviceScaleFactor: 2 });
const party = { id: 'party-nour', name: 'مؤسسة النور', phone: '777123456', isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
function entry(reference: string, type: 'DEBT' | 'PAYMENT' | 'REVERSAL', amount: number, date: string, extra = {}) {
  return { id: 'e-' + reference, reference, type, partyId: party.id, side: 'RECEIVABLE', currency: 'YER', amountMinor: amount, entryDate: date, dueDate: null, description: null, createdAt: 1, reversesEntryId: null, correctionOfId: null, actor: 'owner', purpose: '', ...extra };
}
const entries = [
  entry('D-000001', 'DEBT', 120000, '2026-12-01', { description: 'شراء بضاعة' }),
  entry('D-000002', 'DEBT', 450000, '2026-12-05', { description: 'دفعة مقدمة أقمشة' }),
  entry('D-000003', 'DEBT', 275000, '2026-12-09', { description: 'شحنة ديسمبر' }),
  entry('P-000004', 'PAYMENT', 100000, '2026-12-12', { description: 'سداد نقدي' }),
  entry('P-000005', 'PAYMENT', 25000, '2026-12-18', { description: 'تحويل بنكي' }),
  entry('R-000006', 'REVERSAL', 450000, '2026-12-20', { reversesEntryId: 'e-D-000002', description: 'إلغاء لخطأ في التسعير' }),
];
const allocations = [
  { id: 'a1', paymentEntryId: 'e-P-000004', debtEntryId: 'e-D-000001', amountMinor: 100000, createdAt: 1, voidedAt: null, origin: 'manual' },
  { id: 'a2', paymentEntryId: 'e-P-000005', debtEntryId: 'e-D-000001', amountMinor: 20000, createdAt: 1, voidedAt: null, origin: 'manual' },
];
const business = { name: 'بِقَالَة البَرَكَة', country: 'YE', createdAt: 1, defaultCurrency: 'YER', fxBase: '', registry: '1010456789' };
async function seed(page: Page, data: Record<string, unknown>): Promise<void> {
  await page.goto('/');
  await page.evaluate((seedData) => {
    const wrap = (value: unknown): string => JSON.stringify({ v: 1, data: value });
    for (const [key, value] of Object.entries(seedData)) localStorage.setItem(key, wrap(value));
  }, data);
}
test('probe: statement', async ({ page }) => {
  await seed(page, {
    'qy.business.debts.parties': [party], 'qy.business.debts.entries': entries,
    'qy.business.debts.allocations': allocations, 'qy.business.debts.audit': [],
    'qy.business.settings.business': business,
  });
  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByText('مؤسسة النور').first().click();
  await page.getByTestId('statement-table').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '/downloads/statement-screen-' + test.info().project.name + '.png', fullPage: true });
  await page.addStyleTag({ content: '.qy-nav{display:none !important}' });
  await page.locator('.qy-report').first().screenshot({ path: '/downloads/statement-sheet-' + test.info().project.name + '.png' });
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.waitForTimeout(300);
  await page.locator('.qy-report').first().screenshot({ path: '/downloads/statement-page-2x-' + test.info().project.name + '.png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  const file = await download;
  await file.saveAs('/downloads/statement-test.pdf');
});

test('probe: settings', async ({ page }) => {
  await seed(page, { 'qy.business.settings.business': business });
  await page.goto('/#/settings');
  await page.getByTestId('settings-business').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '/downloads/settings-business.png', fullPage: true });
});

test('probe: fifty rows', async ({ page }) => {
  const many = Array.from({ length: 50 }, (_, index) =>
    entry('D-' + String(100 + index), 'DEBT', 10000 + index * 1500, '2026-11-' + String((index % 28) + 1).padStart(2, '0'), {
      description: 'بند رقم ' + (index + 1),
    }),
  );
  await seed(page, {
    'qy.business.debts.parties': [party],
    'qy.business.debts.entries': many,
    'qy.business.debts.allocations': [],
    'qy.business.debts.audit': [],
    'qy.business.settings.business': business,
  });
  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByText('مؤسسة النور').first().click();
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  const file = await download;
  await file.saveAs('/downloads/statement-50.pdf');
  await page.emulateMedia({ media: 'print' });
  await page.getByTestId('statement-table').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '/downloads/statement-print.png', fullPage: true });
  await page.emulateMedia({ media: 'screen' });
});

test('probe: the number names one statement', async ({ page }) => {
  const older = [entry('D-000009', 'DEBT', 30000, '2026-11-10', { description: 'بند نوفمبر' })];
  await seed(page, {
    'qy.business.debts.parties': [party],
    'qy.business.debts.entries': [...older, ...entries],
    'qy.business.debts.allocations': allocations,
    'qy.business.debts.audit': [],
    'qy.business.settings.business': business,
  });
  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByText('مؤسسة النور').first().click();
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  let download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  await (await download).saveAs('/downloads/ref-all.pdf');
  await page.getByTestId('party-export-close').click();
  await page.getByRole('button', { name: 'هذا الشهر', exact: true }).click();
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  await (await download).saveAs('/downloads/ref-month.pdf');
  await page.getByTestId('party-export-close').click();
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  await (await download).saveAs('/downloads/ref-month-again.pdf');
});

test('probe: no registry prints no line', async ({ page }) => {
  await seed(page, {
    'qy.business.debts.parties': [party],
    'qy.business.debts.entries': entries,
    'qy.business.debts.allocations': allocations,
    'qy.business.debts.audit': [],
    'qy.business.settings.business': { ...business, registry: '' },
  });
  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByText('مؤسسة النور').first().click();
  await page.getByRole('button', { name: 'تصدير', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByTestId('party-export-pdf').click();
  await (await download).saveAs('/downloads/no-registry.pdf');
});

test('probe: budget report', async ({ page }) => {
  const book = {
    id: 'b1',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [
      { category: 'بضاعة', budgetedMinor: 525000, responsible: '', partyId: null },
      { category: 'إيجار', budgetedMinor: 200000, responsible: 'أحمد', partyId: null },
      { category: 'رواتب', budgetedMinor: 500000, responsible: '', partyId: null },
      { category: 'نقل', budgetedMinor: 150000, responsible: '', partyId: null },
      { category: 'تسويق', budgetedMinor: 125000, responsible: '', partyId: null },
      { category: 'أدوات', budgetedMinor: 0, responsible: '', partyId: null },
    ],
  };
  const spend = (id: string, category: string, amount: number, day: string) => ({
    id,
    kind: 'EXPENSE',
    category,
    currency: 'YER',
    amountMinor: amount,
    dateIso: '2026-12-' + day,
    note: null,
    party: null,
    cancelled: false,
    cancelledAt: null,
  });
  const cash = [
    spend('c1', 'بضاعة', 420000, '03'),
    spend('c2', 'إيجار', 200000, '05'),
    spend('c3', 'رواتب', 420000, '07'),
    spend('c4', 'نقل', 190000, '11'),
    {
      id: 'c5',
      kind: 'INCOME',
      category: 'مبيعات',
      currency: 'YER',
      amountMinor: 650000,
      dateIso: '2026-12-09',
      note: null,
      party: null,
      cancelled: false,
      cancelledAt: null,
    },
  ];
  await seed(page, {
    'qy.business.settings.business': business,
    'qy.business.budgets.books': [book],
    'qy.business.cashbook.entries': cash,
  });
  await page.goto('/#/budgets');
  await page.getByTestId('budget-report').first().click();
  await page.waitForTimeout(400);
  await page.addStyleTag({ content: '.qy-nav{display:none !important}' });
  await page.locator('.qy-report').first().screenshot({ path: '/downloads/budget-sheet-' + test.info().project.name + '.png' });
  // The same page on a wide screen, at 2x: the sheet keeps its width and sits in the middle.
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForTimeout(300);
  await page.locator('.qy-report').first().screenshot({ path: '/downloads/budget-page-2x-' + test.info().project.name + '.png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const download = page.waitForEvent('download');
  await page.getByTestId('budget-report-pdf').click();
  await (await download).saveAs('/downloads/budget-report-' + test.info().project.name + '.pdf');
});

test('probe: budgets screen', async ({ page }) => {
  const book = {
    id: 'b1',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [
      { category: 'بضاعة', budgetedMinor: 300000, responsible: '', partyId: null },
      { category: 'إيجار', budgetedMinor: 100000, responsible: '', partyId: null },
    ],
  };
  await seed(page, {
    'qy.business.settings.business': business,
    'qy.business.budgets.books': [book],
  });
  await page.goto('/#/budgets');
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/downloads/budgets-screen.png', fullPage: false });
});

import { expect, test, type Page } from './fixtures';

/**
 * The debts journeys, asserted on what the book actually stores, not on what the screen happens to show.
 * Every test starts on a clean browser profile, so localStorage begins empty.
 */

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  }, key);
}

async function addParty(page: Page, name: string, role: 'customer' | 'supplier'): Promise<void> {
  // The screen opens on what is owed to the book; a new party is added from the people tab.
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByRole('button', { name: 'شخص جديد' }).click();
  await page.getByLabel('الاسم').fill(name);
  if (role === 'supplier') {
    await page.getByLabel('عميل — دين لك').uncheck();
    await page.getByLabel('مورّد — دين عليك').check();
  }
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByTestId('party-view')).toBeVisible();
}

test('a debt, a payment placed on it, and the balance the merchant reads', async ({ page }) => {
  await page.goto('/#/debts');
  await addParty(page, 'أحمد علي', 'customer');

  await page.getByRole('button', { name: 'دين لك' }).click();
  await page.getByLabel('المبلغ').fill('500.00');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();

  await expect(page.getByTestId('entry-view')).toBeVisible();
  await expect(page.getByText('D-000001')).toBeVisible();

  await page.getByRole('button', { name: 'رجوع' }).click();
  await page.getByRole('button', { name: 'سداد جديد' }).click();
  await page.getByLabel('المبلغ').fill('200.00');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();

  await expect(page.getByTestId('allocate-form')).toBeVisible();
  await page.getByRole('button', { name: 'وزّع تلقائيًا على الأقدم' }).click();
  await page.getByRole('button', { name: 'حفظ التوزيع' }).click();
  await expect(page.getByTestId('payment-remaining')).toHaveText('0');

  // What the book stores is the outcome: two entries, one allocation of 200.00.
  const entries = (await stored(page, 'qy.business.debts.entries')) as {
    data: { type: string; amountMinor: number; reference: string }[];
  };
  expect(entries.data).toHaveLength(2);
  expect(entries.data.map((row) => row.reference)).toEqual(['D-000001', 'D-000002']);
  expect(entries.data.map((row) => row.type)).toEqual(['DEBT', 'PAYMENT']);
  expect(entries.data.map((row) => row.amountMinor)).toEqual([50000, 20000]);

  const allocations = (await stored(page, 'qy.business.debts.allocations')) as {
    data: { amountMinor: number; voidedAt: number | null }[];
  };
  expect(allocations.data).toHaveLength(1);
  expect(allocations.data[0]?.amountMinor).toBe(20000);
  expect(allocations.data[0]?.voidedAt).toBeNull();

  // Back on the party: the balance is the debt minus the payment, computed by the ledger.
  await page.getByRole('button', { name: 'رجوع' }).click();
  await expect(page.getByTestId('party-total')).toContainText('300');
});

test('a refused amount writes nothing and says why', async ({ page }) => {
  await page.goto('/#/debts');
  await addParty(page, 'سامي', 'customer');

  await page.getByRole('button', { name: 'دين لك' }).click();
  await page.getByLabel('المبلغ').fill('0');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();
  await expect(page.getByTestId('refusal')).toHaveText('المبلغ يجب أن يكون أكبر من صفر.');

  const entries = await stored(page, 'qy.business.debts.entries');
  expect(entries).toBeNull();
});

test('the customer and supplier lists, and archive then restore', async ({ page }) => {
  await page.goto('/#/debts');
  await addParty(page, 'أحمد', 'customer');
  await page.getByRole('button', { name: 'رجوع' }).click();
  await addParty(page, 'شركة اليمن', 'supplier');
  await page.getByRole('button', { name: 'رجوع' }).click();

  // Back on the list: the people tab holds the customer and supplier filters.
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByRole('button', { name: 'العملاء', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);
  await expect(page.getByTestId('party-row').first()).toContainText('أحمد');

  await page.getByRole('button', { name: 'الموردون', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);
  await expect(page.getByTestId('party-row').first()).toContainText('شركة اليمن');

  await page.getByTestId('party-row').first().click();
  await page.getByRole('button', { name: 'أرشفة' }).click();
  await expect(page.getByText('هذا الشخص مؤرشف')).toBeVisible();

  const archived = (await stored(page, 'qy.business.debts.parties')) as {
    data: { archivedAt: number | null }[];
  };
  expect(archived.data.filter((row) => row.archivedAt !== null)).toHaveLength(1);

  await page.getByRole('button', { name: 'رجوع' }).click();
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await page.getByRole('button', { name: 'المؤرشفون', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);

  await page.getByTestId('party-row').first().click();
  await page.getByRole('button', { name: 'استعادة' }).click();
  const restored = (await stored(page, 'qy.business.debts.parties')) as {
    data: { archivedAt: number | null }[];
  };
  expect(restored.data.every((row) => row.archivedAt === null)).toBe(true);
});

test('damaged debts data is named, not shown as zero', async ({ page }) => {
  await page.goto('/#/debts');
  await page.evaluate(() => {
    localStorage.setItem('qy.business.debts.entries', 'not json at all');
  });
  await page.reload();

  await expect(page.getByTestId('damaged-data')).toBeVisible();
  // No invented empty book, and no button that would write over the damaged rows.
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await expect(page.getByText('لا يوجد أشخاص بعد')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'شخص جديد' })).toHaveCount(0);
});

test('the debts screens read at font scale 2.0 without sideways scroll', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/debts');
  await addParty(page, 'عبد الرحمن محمد صالح', 'customer');
  await page.getByRole('button', { name: 'دين لك' }).click();
  await page.getByLabel('المبلغ').fill('1234.50');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();
  await page.getByRole('button', { name: 'رجوع' }).click();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('party-total')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('debts-rtl-2x.png'), fullPage: true });
});

/**
 * The sideways-scroll check above passes while the date is drawn on top of the line under it: overlap costs no
 * width. This one measures the boxes, so a row that gives the date its own line is the only way it passes.
 */
test('at a doubled root font every statement field keeps its own line', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/debts');
  await addParty(page, 'عبد الرحمن محمد صالح', 'customer');
  await page.getByRole('button', { name: 'دين لك' }).click();
  await page.getByLabel('المبلغ').fill('1234.50');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();
  await page.getByRole('button', { name: 'رجوع' }).click();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  // The first movement under the opening balance: each column name and its value on one line of its own,
  // so a figure can never be read against the wrong column.
  const cells = await page
    .locator('.qy-stmt__table tbody tr')
    .nth(1)
    .evaluate((row) =>
      [...row.querySelectorAll('td')].map((cell) => {
        const rect = cell.getBoundingClientRect();
        return {
          text: (cell.textContent ?? '').trim(),
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          line: Number.parseFloat(getComputedStyle(cell).lineHeight),
        };
      }),
    );

  const shown = cells.filter((cell) => cell.text !== '');
  expect(shown.length).toBeGreaterThanOrEqual(4);
  for (let index = 1; index < shown.length; index += 1) {
    const previous = shown[index - 1];
    const current = shown[index];
    if (previous === undefined || current === undefined) continue;
    // No two fields share a band: each starts below the one before it.
    expect(current.top).toBeGreaterThanOrEqual(previous.bottom - 1);
  }
  // The date reads as a date: the cell is one field, at most two line boxes when its own name wraps.
  const date = shown[0];
  if (date !== undefined) {
    expect(date.text).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(date.height).toBeLessThanOrEqual(date.line * 2 + 6);
  }
});

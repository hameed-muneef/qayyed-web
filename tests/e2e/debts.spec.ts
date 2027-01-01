import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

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

async function addDebtWithParty(
  page: Page,
  name: string,
  role: 'customer' | 'supplier',
  amount: string,
  phone = '',
): Promise<void> {
  await page.getByTestId('debts-add-debt').click();
  if (role === 'supplier') {
    await page.getByTestId('add-debt-side-payable').click();
  }
  const toggleNew = page.getByTestId('add-debt-toggle-new-party');
  if ((await toggleNew.count()) > 0 && (await toggleNew.textContent())?.includes('شخص جديد')) {
    await toggleNew.click();
  }
  await page.getByTestId('add-debt-new-name').fill(name);
  if (phone !== '') {
    await page.getByTestId('add-debt-new-phone').fill(phone);
  }
  await page.getByLabel('المبلغ').fill(amount);
  await page.getByTestId('add-debt-submit').click();
  await expect(page.getByTestId('add-debt-form')).toBeHidden();
  await page.getByTestId('party-row').filter({ hasText: name }).click();
  await expect(page.getByTestId('party-view')).toBeVisible();
}

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

test('a debt, a payment placed on it, and the balance the merchant reads', async ({ page }) => {
  await page.goto('/#/debts');
  await addDebtWithParty(page, 'أحمد علي', 'customer', '500.00', '777123456');

  await expect(page.getByText('D-000001')).toBeVisible();
  // Scoped to the party card: the phone is also printed inside the unified export sheet now.
  // Exact, and inside the party view: the same number is printed again in the statement sheet as «رقم الهاتف: …».
  await expect(page.getByTestId('party-view').getByText('777123456', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'سداد جديد' }).click();
  await page.getByLabel('المبلغ').fill('200.00');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();

  await expect(page.getByTestId('allocate-form')).toBeVisible();
  await page.getByRole('button', { name: 'وزّع تلقائيًا على الأقدم' }).click();
  await page.getByRole('button', { name: 'حفظ التوزيع' }).click();
  await expect(page.getByTestId('payment-remaining')).toHaveText('0');

  // What the book stores is the outcome: two entries, one allocation of 200.00.
  const entries = (await stored(page, 'qy.debts.entries')) as {
    data: { type: string; amountMinor: number; reference: string }[];
  };
  expect(entries.data).toHaveLength(2);
  expect(entries.data.map((row) => row.reference)).toEqual(['D-000001', 'D-000002']);
  expect(entries.data.map((row) => row.type)).toEqual(['DEBT', 'PAYMENT']);
  expect(entries.data.map((row) => row.amountMinor)).toEqual([50000, 20000]);

  const allocations = (await stored(page, 'qy.debts.allocations')) as {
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
  await page.getByTestId('debts-add-debt').click();
  await page.getByTestId('add-debt-new-name').fill('سامي');
  await page.getByLabel('المبلغ').fill('0');
  await page.getByTestId('add-debt-submit').click();
  await expect(page.getByTestId('refusal')).toHaveText('المبلغ يجب أن يكون أكبر من صفر.');

  const parties = await stored(page, 'qy.debts.parties');
  const entries = await stored(page, 'qy.debts.entries');
  expect(parties).toBeNull();
  expect(entries).toBeNull();
});

test('the customer and supplier lists, and archive then restore', async ({ page }) => {
  await page.goto('/#/debts');
  await addDebtWithParty(page, 'أحمد', 'customer', '100.00');
  await page.getByRole('button', { name: 'رجوع' }).click();
  await addDebtWithParty(page, 'شركة اليمن', 'supplier', '200.00');
  await page.getByRole('button', { name: 'رجوع' }).click();

  await page.getByTestId('debts-filter-toggle').click();
  await page.getByRole('button', { name: 'العملاء', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);
  await expect(page.getByTestId('party-row').first()).toContainText('أحمد');

  await page.getByRole('button', { name: 'الموردون', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);
  await expect(page.getByTestId('party-row').first()).toContainText('شركة اليمن');

  await page.getByTestId('party-row').first().click();
  await page.getByRole('button', { name: 'أرشفة' }).click();
  await expect(page.getByText('هذا الشخص مؤرشف')).toBeVisible();

  const archived = (await stored(page, 'qy.debts.parties')) as { data: { archivedAt: number | null }[] };
  expect(archived.data.filter((row) => row.archivedAt !== null)).toHaveLength(1);

  await page.getByRole('button', { name: 'رجوع' }).click();
  await page.getByTestId('debts-filter-toggle').click();
  await page.getByRole('button', { name: 'المؤرشفون', exact: true }).click();
  await expect(page.getByTestId('party-row')).toHaveCount(1);

  await page.getByTestId('party-row').first().click();
  await page.getByRole('button', { name: 'استعادة' }).click();
  const restored = (await stored(page, 'qy.debts.parties')) as { data: { archivedAt: number | null }[] };
  expect(restored.data.every((row) => row.archivedAt === null)).toBe(true);
});

test('damaged debts data is named, not shown as zero', async ({ page }) => {
  await page.goto('/#/debts');
  await page.evaluate(() => {
    localStorage.setItem('qy.debts.entries', 'not json at all');
  });
  await page.reload();

  const state = page.getByTestId('damaged-data');
  await expect(state).toBeVisible();
  await expect(state).toContainText('تعذّرت قراءة دفتر الديون');
  await expect(page.getByTestId('unreadable-retry')).toBeVisible();
  // No invented empty book, no balances, and no button that would write over the damaged rows.
  await expect(page.getByText('لا توجد ديون بعد')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'إضافة دين' })).toHaveCount(0);
  await expect(page.getByText('دين لك')).toHaveCount(0);
});

/**
 * The half that protects the file: a save attempted in that state is refused before any store is touched, so the
 * bytes that could not be read are still the bytes on disk afterwards.
 */
test('a save on an unreadable debts book is refused and writes nothing', async ({ page }) => {
  await page.goto('/#/debts');
  await page.evaluate(() => {
    localStorage.setItem('qy.debts.entries', 'not json at all');
  });
  await page.reload();

  // The screen keeps the controls away, and the write path refuses anyway if it is reached.
  const outcome = await page.evaluate(async () => {
    // A computed specifier: the dev server resolves it at runtime, and the type checker has nothing to resolve.
    const modulePath = '/src/features/debts/write.ts';
    const write = (await import(/* @vite-ignore */ modulePath)) as {
      addParty: (input: {
        name: string;
        phone: string;
        isCustomer: boolean;
        isSupplier: boolean;
      }) => Promise<{ ok: boolean; code?: string }>;
    };
    const result = await write.addParty({
      name: 'أحمد علي',
      phone: '',
      isCustomer: true,
      isSupplier: false,
    });
    return { ok: result.ok, code: result.ok ? null : (result.code ?? null) };
  });
  expect(outcome).toEqual({ ok: false, code: 'bookUnreadable' });

  // Nothing was written over it: the unreadable bytes are exactly what is still stored.
  const bytes = await page.evaluate(() => localStorage.getItem('qy.debts.entries'));
  expect(bytes).toBe('not json at all');
});

test('the debts screens keep their layout when the system asks for a larger font', async ({
  page,
}, testInfo) => {
  // The app pins its type scale, so a phone set to 2.0 never reaches the layout: the screens stay the standard
  // screens and cannot start scrolling sideways.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/debts');
  await addDebtWithParty(page, 'عبد الرحمن محمد صالح', 'customer', '1234.50');

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  // The requested root does not land: that is the whole reason the layout cannot reflow.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('16px');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('party-total')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('debts-rtl-2x.png'), fullPage: true });
});

/**
 * The sideways-scroll check above passes while the date is drawn on top of the line under it: overlap costs no
 * width. This one measures the boxes, so a card that gives the date its own line is the only way it passes.
 */
test('at a doubled root font the statement gives the date its own line, unbroken', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/debts');
  await addDebtWithParty(page, 'عبد الرحمن محمد صالح', 'customer', '1234.50');

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });

  // The date sits in its own column and shares no pixels with the description beside it, and it is one line,
  // not a date broken in two.
  const boxes = await page
    .getByTestId('statement-sheet')
    .locator('tbody tr')
    .nth(1)
    .evaluate((row) => {
      const lineHeight = (element: Element): number => {
        const style = getComputedStyle(element);
        const stated = Number.parseFloat(style.lineHeight);
        return Number.isFinite(stated) ? stated : Number.parseFloat(style.fontSize) * 1.2;
      };
      const box = (selector: string) => {
        const found = row.querySelector(selector);
        if (found === null) throw new Error('the statement row has no ' + selector);
        const rect = found.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          height: rect.height,
          lineHeight: lineHeight(found),
        };
      };
      return { date: box('td:nth-child(1)'), description: box('td:nth-child(2)') };
    });

  const intersects = (a: typeof boxes.date, b: typeof boxes.date): boolean =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  // The date is one line, not a date broken in two: the figure inside the cell is measured, because a table cell
  // is as tall as its row and a range over bidi text reports a rectangle per run rather than per line.
  const figure = await page
    .getByTestId('statement-sheet')
    .locator('tbody tr')
    .nth(1)
    .locator('td:nth-child(1) .qy-uexp__num')
    .evaluate((element) => {
      const style = getComputedStyle(element);
      const stated = Number.parseFloat(style.lineHeight);
      return {
        height: element.getBoundingClientRect().height,
        lineHeight: Number.isFinite(stated) ? stated : Number.parseFloat(style.fontSize) * 1.2,
      };
    });

  expect(intersects(boxes.date, boxes.description)).toBe(false);
  expect(figure.height).toBeLessThanOrEqual(figure.lineHeight * 1.6);
});

/**
 * The row that used to run off the screen: at 360 the filter row overflowed by 129px (measured on 4d9d0d0), and
 * the same row is checked at 320 while it is here. What must not happen is the page scrolling sideways; a strip
 * that holds its own overflow on purpose is how the tabs and the filters stay reachable on a narrow phone.
 */
test('nothing overflows the screen on the debts row, at 360 and at 320', async ({ page }) => {
  const party = (id: string, name: string) => ({
    id,
    name,
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  });
  const entry = (id: string, partyId: string, reference: string) => ({
    id,
    reference,
    type: 'DEBT',
    partyId,
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 500_000,
    entryDate: '2026-12-01',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
  });

  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(
      (payload) => {
        window.localStorage.setItem('qy.debts.parties', JSON.stringify({ v: 1, data: payload.parties }));
        window.localStorage.setItem('qy.debts.entries', JSON.stringify({ v: 1, data: payload.entries }));
      },
      {
        parties: [party('p1', 'أحمد علي'), party('p2', 'شركة النور للتجارة والتوزيع المحدودة')],
        entries: [entry('e1', 'p1', 'D-000001'), entry('e2', 'p2', 'D-000002')],
      },
    );
    await page.goto('/#/debts');
    await expect(page.getByTestId('party-row').first()).toBeVisible();

    const box = await page.evaluate(() => {
      const doc = document.documentElement;
      const outside: string[] = [];
      for (const el of Array.from(document.body.querySelectorAll('*'))) {
        if (el.classList.contains('qy-skip')) continue;
        let scrolls = false;
        for (let node = el.parentElement; node !== null; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (
            (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
            node.scrollWidth > node.clientWidth
          ) {
            scrolls = true;
            break;
          }
        }
        if (scrolls) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0) continue;
        const over = Math.max(rect.right - window.innerWidth, -rect.left);
        if (over > 1) outside.push(el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 40));
      }
      return {
        scroll: Math.max(doc.scrollWidth, document.body.scrollWidth),
        client: doc.clientWidth,
        outside,
      };
    });

    expect(box.outside, 'nothing stands outside the screen at ' + width).toEqual([]);
    expect(box.scroll, 'the page does not scroll sideways at ' + width).toBeLessThanOrEqual(box.client + 1);
  }
});

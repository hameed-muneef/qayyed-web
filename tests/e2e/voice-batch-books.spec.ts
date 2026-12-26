import { expect, test, type Page } from '@playwright/test';

/**
 * A spoken batch that was left staged in one book, and a second book on the same device.
 *
 * Benign and synthetic: the recogniser answers a fixed sentence, the "refusal" is the test's own wrapper around
 * localStorage.setItem throwing once, and both books are seeded by the test. No real failure is induced.
 *
 * The rule: a draft staged in book A is never offered in book B, never counted in either book's totals, and never
 * committed in B. An ordinary save in B stays in B.
 */

const SENTENCE = 'صرفت 2000 بنزين و3000 غداء و1500 قهوة';

async function installFake(page: Page): Promise<void> {
  await page.addInitScript((said) => {
    class FakeRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start(): void {
        setTimeout(() => {
          this.onresult?.({ results: [[{ transcript: said }]] });
          this.onend?.();
        }, 10);
      }
      stop(): void {
        this.onend?.();
      }
      abort(): void {
        this.onend?.();
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;

    const flags = window as unknown as { refuseNextBookWrite: boolean };
    flags.refuseNextBookWrite = false;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key: string, value: string): void {
      if (flags.refuseNextBookWrite && String(key).startsWith('qy.cashbook.entries')) {
        flags.refuseNextBookWrite = false;
        throw new DOMException('refused by the test', 'QuotaExceededError');
      }
      original.call(this, key, value);
    };
  }, SENTENCE);
}

async function seedFirstBook(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(() => {
    const put = (key: string, data: unknown): void =>
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    put('qy.settings.business', {
      name: 'بقانة البركة',
      country: 'YE',
      createdAt: 1,
      defaultCurrency: 'YER',
      fxBase: '',
      registry: '5512',
    });
    put('qy.cashbook.entries', []);
    put('qy.debts.parties', []);
    put('qy.debts.entries', []);
    put('qy.debts.allocations', []);
    put('qy.debts.counters', { entry: 0 });
  });
}

async function openSwitcher(page: Page): Promise<void> {
  // The settings screen carries the same switcher the home bar does, and it is there at every width.
  await page.goto('/#/settings');
  await page.getByTestId('book-switcher-trigger').click();
  await expect(page.getByTestId('book-switcher-sheet')).toBeVisible();
}

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((name) => {
    const raw = localStorage.getItem(name);
    return raw === null ? null : (JSON.parse(raw) as { data: unknown }).data;
  }, key);
}

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test('a draft staged in one book is never offered, counted or committed in another', async ({ page }) => {
  await installFake(page);
  await seedFirstBook(page);
  await page.goto('/#/');
  const balanceA = await page.getByTestId('dashboard-hero-balance').innerText();

  // Book A: a spoken batch the device refuses, left staged when the app is restarted.
  await page.getByTestId('quick-btn-voice').click();
  await expect(page.getByTestId('voice-batch-item-2')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { refuseNextBookWrite: boolean }).refuseNextBookWrite = true;
  });
  await page.getByTestId('voice-batch-save').click();
  await expect(page.getByTestId('voice-batch-modal')).toContainText('ما اتسجلتش الحركات');
  await page.reload();
  await expect(page.getByTestId('dashboard-hero-balance')).toHaveText(balanceA);
  expect(await stored(page, 'qy.cashbook.entries')).toEqual([]);
  expect(await stored(page, 'qy.cashbook.stagedBatch')).not.toBeNull();

  // A second book, created and opened the way a merchant would.
  await openSwitcher(page);
  await page.getByTestId('book-create-open').click();
  await page.getByTestId('book-create-name').fill('دفتر السوق');
  await page.getByTestId('book-create-currency').selectOption('YER');
  await page.getByTestId('book-create-submit').click();
  await expect(page.getByTestId('book-switcher-sheet')).toHaveCount(0);
  await page.goto('/#/');

  const registry = (await stored(page, 'qy.books.registry')) as { id: string }[] | null;
  const bookB = registry?.find((book) => book.id !== 'default');
  expect(bookB).toBeTruthy();
  const b = bookB!.id;

  // In book B: nothing is offered, nothing is counted, and A's draft is still A's.
  await expect(page.getByTestId('voice-batch-modal')).toHaveCount(0);
  expect(await stored(page, `qy.b.${b}.cashbook.stagedBatch`)).toBeNull();
  expect((await stored(page, `qy.b.${b}.cashbook.entries`)) ?? []).toEqual([]);
  expect(await stored(page, 'qy.cashbook.stagedBatch')).not.toBeNull();
  expect(await stored(page, 'qy.cashbook.entries')).toEqual([]);

  // An ordinary save in B stays in B.
  await page.getByTestId('quick-btn-income').click();
  await page.getByTestId('cashbook-amount').fill('700');
  await page.getByTestId('cashbook-category').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();
  await expect(page.getByTestId('cashbook-amount')).toHaveCount(0);
  const inB = (await stored(page, `qy.b.${b}.cashbook.entries`)) as unknown[];
  expect(inB).toHaveLength(1);
  // Book A did not gain it, and its staged draft is untouched.
  expect(await stored(page, 'qy.cashbook.entries')).toEqual([]);
  expect(await stored(page, 'qy.cashbook.stagedBatch')).not.toBeNull();

  // Back in A: its own state, unchanged, and nothing from B.
  await openSwitcher(page);
  await page.getByTestId('book-pick-default').click();
  await expect(page.getByTestId('book-switcher-sheet')).toHaveCount(0);
  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-hero-balance')).toHaveText(balanceA);
  expect(await stored(page, 'qy.cashbook.entries')).toEqual([]);
  expect(((await stored(page, `qy.b.${b}.cashbook.entries`)) as unknown[]).length).toBe(1);
  await expect(page.getByTestId('voice-batch-modal')).toHaveCount(0);
});

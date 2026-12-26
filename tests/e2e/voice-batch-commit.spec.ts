import { expect, test, type Page } from '@playwright/test';

/**
 * A spoken batch committed in one staged write, with the device refusing the book once.
 *
 * Benign and synthetic: the recogniser answers a fixed sentence, and the "refusal" is the test's own wrapper around
 * localStorage.setItem throwing once. No real storage failure is induced, nothing real is recorded.
 *
 * What is pinned is what the merchant sees and what the book holds: the batch stays on screen after the refusal, no row
 * reached the book, the balance did not move, one retry saves the same three rows once, and abandoning or relaunching
 * the review leaves no half-batch in the book.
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

    // The device refuses the book's next write, once, and takes everything after it.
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

async function seedBook(page: Page): Promise<void> {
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

async function speakAndArm(page: Page): Promise<void> {
  await page.getByTestId('quick-btn-voice').click();
  await expect(page.getByTestId('voice-batch-modal')).toBeVisible();
  await expect(page.getByTestId('voice-batch-item-2')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { refuseNextBookWrite: boolean }).refuseNextBookWrite = true;
  });
}

async function storedBook(page: Page): Promise<{ rows: unknown[]; staged: unknown }> {
  return page.evaluate(() => {
    const entries = localStorage.getItem('qy.cashbook.entries');
    const staged = localStorage.getItem('qy.cashbook.stagedBatch');
    return {
      rows: (JSON.parse(entries ?? '{"data":[]}') as { data: unknown[] }).data,
      staged: staged === null ? null : (JSON.parse(staged) as { data: unknown }).data,
    };
  });
}

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

test('a refused batch keeps the rows, moves no balance, and saves once on the retry', async ({ page }) => {
  await installFake(page);
  await seedBook(page);
  await page.goto('/#/');
  const balanceBefore = await page.getByTestId('dashboard-hero-balance').innerText();

  // The device refuses the book write. The save can finish before the screen paints its "saving" line, so what is
  // pinned here is the state after it, not a frame that may never be drawn: the batch, the book, and the balance.
  await speakAndArm(page);
  await page.getByTestId('voice-batch-save').click();

  const modal = page.getByTestId('voice-batch-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('ما اتسجلتش الحركات على الجهاز');
  await expect(page.getByTestId('voice-batch-item-2')).toBeVisible();
  const refused = await storedBook(page);
  expect(refused.rows).toHaveLength(0);
  // The batch is kept under its own key, so the retry writes the same rows rather than a new batch.
  expect(refused.staged).not.toBeNull();
  // No balance moved on the screen either.
  await expect(page.getByTestId('dashboard-hero-balance')).toHaveText(balanceBefore);
  await page.screenshot({ path: 'shots/voice-batch-refused-390.png' });

  // One retry, and it saves the three rows once.
  await page.getByTestId('voice-batch-save').click();
  await expect(modal).toHaveCount(0);
  const saved = await storedBook(page);
  expect(saved.rows).toHaveLength(3);
  await page.screenshot({ path: 'shots/voice-batch-saved-390.png' });
});

test('closing the review after a refusal leaves no half-batch behind', async ({ page }) => {
  await installFake(page);
  await seedBook(page);
  await page.goto('/#/');
  const balanceBefore = await page.getByTestId('dashboard-hero-balance').innerText();

  await speakAndArm(page);
  await page.getByTestId('voice-batch-save').click();
  await expect(page.getByTestId('voice-batch-modal')).toContainText('ما اتسجلتش الحركات');

  // The merchant gives up on this batch and closes the review.
  await page.getByTestId('voice-batch-modal').getByLabel('إغلاق').click();
  await expect(page.getByTestId('voice-batch-modal')).toHaveCount(0);
  const afterClose = await storedBook(page);
  expect(afterClose.rows).toHaveLength(0);
  expect(afterClose.staged).toBeNull();
  await expect(page.getByTestId('dashboard-hero-balance')).toHaveText(balanceBefore);

  // A new batch starts clean: three rows, its own ids, and one save.
  await page.getByTestId('quick-btn-voice').click();
  await expect(page.getByTestId('voice-batch-modal')).toBeVisible();
  await page.getByTestId('voice-batch-save').click();
  await expect(page.getByTestId('voice-batch-modal')).toHaveCount(0);
  const afterNew = await storedBook(page);
  expect(afterNew.rows).toHaveLength(3);
});

test('a relaunch in the middle of a refused batch moves no total and offers no draft', async ({ page }) => {
  await installFake(page);
  await seedBook(page);
  await page.goto('/#/');
  const balanceBefore = await page.getByTestId('dashboard-hero-balance').innerText();

  await speakAndArm(page);
  await page.getByTestId('voice-batch-save').click();
  await expect(page.getByTestId('voice-batch-modal')).toContainText('ما اتسجلتش الحركات');

  await page.reload();
  await expect(page.getByTestId('dashboard-hero-balance')).toHaveText(balanceBefore);
  // Nothing is offered back: the staged copy is not a draft the app reads, so it cannot reappear in the wrong shape.
  await expect(page.getByTestId('voice-batch-modal')).toHaveCount(0);
  const afterRelaunch = await storedBook(page);
  expect(afterRelaunch.rows).toHaveLength(0);
  expect(afterRelaunch.staged).not.toBeNull();
});

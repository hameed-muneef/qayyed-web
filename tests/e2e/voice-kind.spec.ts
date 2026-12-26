import { expect, test } from '@playwright/test';

/**
 * The kind a spoken sentence leaves open. A browser cannot speak, so the recogniser is replaced with one that
 * answers with a fixed sentence: everything after it is the app's own path - the parse, the routing, the prompt,
 * the buttons - and that is what is asserted.
 */

async function seedBook(page: import('@playwright/test').Page): Promise<void> {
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

/** A recogniser that says one sentence: «أديت للعميل سالم 5000 ريال يمني» decides no kind. */
async function speak(page: import('@playwright/test').Page, sentence: string): Promise<void> {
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
  }, sentence);
}

const UNDECIDED = 'أديت للعميل سالم 5000 ريال يمني';

test.describe('a spoken sentence with no kind', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('asks «النوع؟», and مصروف sets the kind while the amount and the name stay', async ({ page }) => {
    await speak(page, UNDECIDED);
    await seedBook(page);
    await page.goto('/#/');
    await page.getByTestId('quick-btn-voice').click();

    const prompt = page.getByTestId('voice-kind-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('النوع؟');

    await page.getByTestId('voice-kind-expense').click();
    await expect(prompt).toBeHidden();
    await expect(page.getByLabel(/المبلغ/)).toHaveValue('5,000');
    await expect(page.getByTestId('cashbook-party')).toHaveValue('سالم');
    await expect(page.getByTestId('cashbook-error')).toHaveCount(0);
  });

  test('دخل sets the kind and keeps the same amount and name', async ({ page }) => {
    await speak(page, UNDECIDED);
    await seedBook(page);
    await page.goto('/#/');
    await page.getByTestId('quick-btn-voice').click();

    await page.getByTestId('voice-kind-income').click();
    await expect(page.getByTestId('voice-kind-prompt')).toBeHidden();
    await expect(page.getByLabel(/المبلغ/)).toHaveValue('5,000');
    await expect(page.getByTestId('cashbook-party')).toHaveValue('سالم');
  });

  test('دين hands the same amount and name to the debt sheet', async ({ page }) => {
    await speak(page, UNDECIDED);
    await seedBook(page);
    await page.goto('/#/');
    await page.getByTestId('quick-btn-voice').click();

    await page.getByTestId('voice-kind-debt').click();
    await expect(page.getByRole('dialog', { name: 'إضافة دين جديد' })).toBeVisible();
    await expect(page.getByLabel(/المبلغ/)).toHaveValue('5,000');
    await expect(page.getByTestId('quick-debt-party')).toHaveValue('سالم');
  });

  test('a sentence that decided its kind shows the compact quick-confirm card and opens full sheet on edit', async ({
    page,
  }) => {
    await speak(page, 'صرفت 500 ريال يمني بنزين');
    await seedBook(page);
    await page.goto('/#/');
    await page.getByTestId('quick-btn-voice').click();

    await expect(page.getByTestId('voice-kind-prompt')).toHaveCount(0);
    await expect(page.getByTestId('voice-quick-confirm')).toBeVisible();
    await expect(page.getByTestId('voice-quick-amount')).toContainText('500');

    await page.getByTestId('voice-quick-edit').click();
    await expect(page.getByLabel(/المبلغ/)).toHaveValue('500');
  });
});

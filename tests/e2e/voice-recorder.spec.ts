import { expect, test } from '@playwright/test';

/**
 * The plumbing under the microphone, without a real one: a saved Groq key makes the button record, Chromium's fake
 * capture device stands in for the microphone, and the test watches that the recorder actually started. What is
 * left untested after this is only the phone's own recogniser.
 */
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['microphone'],
});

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
  });
}

test('a saved key makes the button ask for the microphone and start recording', async ({ page }) => {
  // Watch the recorder itself: the flag is set the moment a MediaRecorder starts.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { MediaRecorder: typeof MediaRecorder };
    const Original = w.MediaRecorder;
    class Watched extends Original {
      start(timeslice?: number): void {
        (window as unknown as Record<string, unknown>).__recorderStarted = true;
        super.start(timeslice);
      }
    }
    w.MediaRecorder = Watched as unknown as typeof MediaRecorder;
  });

  await seedBook(page);
  await page.goto('/#/more');
  await page.getByTestId('settings-voice').scrollIntoViewIfNeeded();
  await page.getByTestId('settings-groq-key').fill('gsk_test_key_for_the_plumbing_only');
  await page.getByTestId('settings-groq-save').click();
  await expect(page.getByTestId('voice-key-state')).toContainText('Groq مفعّل');

  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-open-expense').click();
  await page.getByTestId('voice-entry-btn').click();

  // The sheet asks for the microphone and the recorder starts; the status bar says it is recording.
  await expect(page.getByTestId('voice-entry-status')).toContainText('جارٍ التسجيل', { timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__recorderStarted)).toBe(
    true,
  );
});

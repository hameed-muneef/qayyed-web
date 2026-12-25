import { expect, test } from '@playwright/test';

/**
 * The plumbing under the microphone, without a real one: Chromium's fake capture device stands in for the
 * microphone, the transcription service answers with a sentence, and the test watches the whole chain - the button
 * asks for the microphone, a recorder starts, the transcript reaches the parser, and the fields fill. What is left
 * untested after this is only the phone's own recogniser.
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

// The recorder stops itself after eight seconds, so the journey needs more room than the default thirty.
test.setTimeout(90_000);

test('a saved key makes the button ask for the microphone, record, and fill the form from the transcript', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & {
      MediaRecorder: typeof MediaRecorder;
    };
    // Both facts the test needs: the microphone was asked for, and a recorder actually started.
    const devices = navigator.mediaDevices as MediaDevices;
    const ask = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints?: MediaStreamConstraints): Promise<MediaStream> => {
      w.__micAsked = true;
      return ask(constraints);
    };
    const Original = w.MediaRecorder;
    class Watched extends Original {
      start(timeslice?: number): void {
        w.__recorderStarted = true;
        super.start(timeslice);
      }
    }
    w.MediaRecorder = Watched as unknown as typeof MediaRecorder;
  });

  // The transcription service is the only outside piece; it answers as if it had heard the sentence.
  await page.route('https://api.groq.com/openai/v1/audio/transcriptions', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ text: 'دفعت إيجار خمسة آلاف' }),
    }),
  );

  await seedBook(page);
  await page.goto('/#/settings');
  await page.getByTestId('settings-groq-key').fill('gsk_test_key_for_the_plumbing_only');
  await page.getByTestId('settings-groq-save').click();
  await expect(page.getByTestId('voice-key-state')).toContainText('Groq مفعّل');

  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-open-expense').click();
  await page.getByTestId('voice-entry-btn').first().click();

  // The microphone is asked for and the recorder starts; the bar says it is listening.
  await expect(page.getByTestId('voice-entry-status').first()).toContainText('جارٍ الاستماع', {
    timeout: 15_000,
  });
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__micAsked)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__recorderStarted)).toBe(
    true,
  );

  // It stops itself after eight seconds, the transcript goes through the parser, and the fields fill.
  await expect(page.getByTestId('cashbook-amount')).toHaveValue('5000', { timeout: 25_000 });
  await expect(page.getByTestId('cashbook-note')).toHaveValue(/إيجار/);
});

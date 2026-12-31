import { expect, test } from '@playwright/test';
import { HELP_TOPICS } from '../../src/features/help/topics';

/**
 * «مساعدة»: the section that explains how the app works, and the bridge to it from the one place a merchant types.
 *
 * The section is checked whole — every topic on screen, the search narrowing it — and the bridge is checked where it
 * belongs: on the generic «ما فهمت السؤال» refusal, not on the refusals that ask which person was meant.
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
  });
}

test.use({ viewport: { width: 360, height: 760 } });

test('the help section opens from settings and shows every topic', async ({ page }) => {
  await seedBook(page);
  await page.goto('/#/settings');

  const entry = page.getByTestId('settings-to-help');
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('مساعدة');
  await entry.click();

  await expect(page.getByTestId('help-screen')).toBeVisible();
  const topics = page.getByTestId('help-topic');
  await expect(topics).toHaveCount(HELP_TOPICS.length);
  // Every topic by name, not just by count.
  for (const topic of HELP_TOPICS) {
    await expect(page.locator(`[data-topic="${topic.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-topic="${topic.id}"]`)).toContainText(topic.title);
  }
  await expect(page.getByTestId('help-count')).toContainText(String(HELP_TOPICS.length));

  await page.screenshot({ path: 'shots/help-360.png' });
});

test('the search narrows the list and says when nothing matches', async ({ page }) => {
  await seedBook(page);
  await page.goto('/#/help');

  const search = page.getByTestId('help-search');
  await search.fill('نسخة');
  await expect(page.locator('[data-topic="backup"]')).toBeVisible();
  expect(await page.getByTestId('help-topic').count()).toBeLessThan(HELP_TOPICS.length);

  await search.fill('قسط');
  await expect(page.locator('[data-topic="installments"]')).toBeVisible();
  await expect(page.locator('[data-topic="backup"]')).toHaveCount(0);

  await search.fill('ززززز');
  await expect(page.getByTestId('help-empty')).toBeVisible();
  await expect(page.getByTestId('help-topic')).toHaveCount(0);

  await search.fill('');
  await expect(page.getByTestId('help-topic')).toHaveCount(HELP_TOPICS.length);
});

test('the ask screen offers the help section on a question it cannot understand', async ({ page }) => {
  await seedBook(page);
  await page.goto('/#/');
  await page.getByTestId('floating-bot-btn').click();
  await expect(page.getByTestId('ask-screen')).toBeVisible();

  // A how-to question: the ask screen has no answer for it, and the bridge says where the answer is.
  await page.getByTestId('ask-input').fill('كيف أسجل دين جديد في التطبيق');
  await page.getByTestId('ask-send').click();
  await expect(page.getByTestId('ask-headline')).toContainText('ما فهمت');
  const bridge = page.getByTestId('ask-help-bridge');
  await expect(bridge).toBeVisible();
  await expect(bridge).toContainText('المساعدة فيها الشرح');

  await page.screenshot({ path: 'shots/ask-help-bridge-360.png' });

  await page.getByTestId('ask-help-open').click();
  await expect(page.getByTestId('help-screen')).toBeVisible();
  await expect(page.getByTestId('help-topic')).toHaveCount(HELP_TOPICS.length);
});

test('a refusal about which person was meant carries no bridge', async ({ page }) => {
  await seedBook(page);
  await page.evaluate(() => {
    const put = (key: string, data: unknown): void =>
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    put('qy.debts.parties', [
      {
        id: 'p1',
        name: 'أحمد علي',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
      {
        id: 'p2',
        name: 'أحمد العمري',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
    ]);
  });
  await page.goto('/#/');
  await page.getByTestId('floating-bot-btn').click();
  await page.getByTestId('ask-input').fill('كم باقي عند أحمد');
  await page.getByTestId('ask-send').click();

  await expect(page.getByTestId('ask-headline')).toContainText('حسابات');
  await expect(page.getByTestId('ask-help-bridge')).toHaveCount(0);
});

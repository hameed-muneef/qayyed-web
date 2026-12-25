import { expect, test } from '@playwright/test';

/**
 * The recurring templates: one post per period, and a refusal that looks like a refusal.
 *
 * The note under «قوالب سريعة» was drawn in the book's green success box whatever it said, so «حركة «إيجار»
 * مسجّلة بالفعل في هذه الفترة» arrived in the same green as «تم تسجيل … في الصندوق». Green says it worked.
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
    put('qy.debts.parties', []);
    put('qy.debts.entries', []);
    put('qy.debts.allocations', []);
    put('qy.cashbook.entries', []);
    put('qy.cashbook.recurring', []);
  });
}

test.describe('a recurring template on the cashbook', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('posts once, and the second post is refused in the book error style', async ({ page }) => {
    await seedBook(page);
    await page.goto('/#/cashbook');
    // The templates live on their own tab, inside the movements sheet.
    await page.getByTestId('cashbook-tool-movements').click();
    await page.getByRole('tab', { name: /المتكررة/ }).click();
    const panel = page.getByTestId('cashbook-recurring');
    await expect(panel).toBeVisible();

    await page.getByTestId('recurring-add-toggle').click();
    await page.getByTestId('recurring-label').fill('إيجار');
    await page.getByTestId('recurring-amount').fill('150');
    await page.getByTestId('recurring-save').click();

    const post = panel.locator('[data-testid^="recurring-post-"]').first();
    await post.click();

    // The first post is the book saying yes, and it says so in the success style.
    const note = page.getByTestId('recurring-note');
    await expect(note).toContainText('تم تسجيل');
    await expect(note).toHaveClass(/qy-cash__ok/);

    // The second post in the same period is refused: the sentence says so, and so must the box.
    await post.click();
    await expect(note).toContainText('مسجّلة بالفعل في هذه الفترة');
    await expect(note).toHaveClass(/qy-cash__error/);
    await expect(note).toHaveAttribute('role', 'alert');
    await expect(note).not.toHaveClass(/qy-cash__ok/);
  });
});

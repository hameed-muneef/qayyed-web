import { test, type Page } from '@playwright/test';

/** Temporary: renders the statement and the exported PDF so a human can look at them. */

async function back(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'رجوع' });
  if ((await button.count()) > 0) await button.first().click();
}

test('shots: the statement page and the exported PDF', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/#/debts');

  await page.getByRole('button', { name: 'شخص جديد' }).click();
  await page.getByLabel('الاسم').fill('بقانة البركة');
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await page.getByTestId('party-view').waitFor();

  await page.getByRole('button', { name: 'دين لك' }).click();
  await page.getByLabel('المبلغ').fill('120000');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();
  await page.getByTestId('entry-view').waitFor();
  await back(page);

  await page.getByRole('button', { name: 'سداد جديد' }).click();
  await page.getByLabel('المبلغ').fill('50000');
  await page.getByRole('button', { name: 'حفظ القيد' }).click();
  const allocate = page.getByTestId('allocate-form');
  if ((await allocate.count()) > 0) {
    await page.getByRole('button', { name: 'وزّع تلقائيًا على الأقدم' }).click();
    await page.getByRole('button', { name: 'حفظ التوزيع' }).click();
  }
  await back(page);

  await page.goto('/#/debts');
  await page.getByText('بقانة البركة').first().click();
  await page.getByTestId('party-view').waitFor();

  const sheet = page.getByTestId('statement-sheet');
  await sheet.scrollIntoViewIfNeeded();
  await sheet.screenshot({ path: 'shots/statement-desktop.png' });

  await page.setViewportSize({ width: 390, height: 900 });
  await sheet.scrollIntoViewIfNeeded();
  await sheet.screenshot({ path: 'shots/statement-phone.png' });
  // What the phone actually shows at the end of the sheet: the closing row and the footer must clear the app's bar.
  await page.getByTestId('statement-sheet').locator('tfoot').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'shots/statement-phone-bottom.png' });

  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.getByTestId('party-export-open').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('party-export-pdf').click(),
  ]);
  await download.saveAs('shots/statement.pdf');
});

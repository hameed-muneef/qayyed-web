import { test } from '@playwright/test';

test('shots', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-open-income').click();
  await page.getByLabel('المبلغ').fill('1250.50');
  await page.getByPlaceholder('اختر أو اكتب التصنيف...').fill('مبيعات');
  await page.getByRole('button', { name: 'حفظ الدخل' }).click();
  await page.getByRole('dialog', { name: 'الحركات المالية' }).waitFor();
  await page.getByRole('dialog', { name: 'الحركات المالية' }).getByRole('button', { name: 'إغلاق' }).click();
  await page.waitForTimeout(300);
  await page.getByTestId('cashbook-open-expense').click();
  await page.getByLabel('المبلغ').fill('1750.25');
  await page.getByPlaceholder('اختر أو اكتب التصنيف...').fill('إيجار');
  await page.getByRole('button', { name: 'حفظ المصروف' }).click();
  await page.getByRole('dialog', { name: 'الحركات المالية' }).waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/downloads/nosign-cashbook-movements.png' });

  await page.goto('/#/');
  await page.getByTestId('dashboard-stats-grid').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/downloads/nosign-dashboard.png' });
});

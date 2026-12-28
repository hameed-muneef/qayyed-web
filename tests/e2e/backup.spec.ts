import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** Backup, restore, export and share. */

const PASSWORD = 'qayyed-pass-2026';

async function seedShop(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await page.getByTestId('settings-business-name').fill('بقالة النور');
  await page.getByTestId('settings-business-country').selectOption('EG');
  await page.getByTestId('settings-business-save').click();
  await expect(page.getByTestId('settings-business-message')).toContainText('حُفظت');
}

async function makeBackup(page: Page): Promise<string> {
  await page.goto('/#/settings/backup');
  await page.getByTestId('backup-password').fill(PASSWORD);
  await page.getByTestId('backup-password-repeat').fill(PASSWORD);
  const download = page.waitForEvent('download');
  await page.getByTestId('backup-make').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^qayyed-\d{8}-\d{4}\.qyb$/);
  const path = await file.path();
  expect(path).not.toBeNull();
  return path ?? '';
}

async function eraseEverything(page: Page): Promise<void> {
  await page.getByTestId('backup-erase-word').fill('حذف');
  await page.getByTestId('backup-erase-run').click();
  await page.waitForTimeout(500);
}

test('a backup is written, its recovery key is shown once, and it restores into an erased book', async ({
  page,
}) => {
  await seedShop(page);
  const path = await makeBackup(page);

  await expect(page.getByTestId('backup-recovery-key')).toContainText('-');
  await expect(page.getByTestId('backup-message')).toContainText('نُزّلت النسخة');
  await expect(page.getByTestId('backup-state')).not.toContainText('لم تُنشئ نسخة بعد');

  await eraseEverything(page);
  await page.goto('/#/settings');
  await expect(page.getByTestId('settings-business-name')).toHaveValue('');

  await page.goto('/#/settings/backup');
  await page.getByTestId('backup-file').setInputFiles(path);
  // The card reads the file from the outside only: the counts wait until the body has been opened.
  await expect(page.getByTestId('backup-summary-unverified')).toBeVisible();
  await expect(page.getByTestId('backup-summary')).toHaveCount(0);
  await page.getByTestId('backup-secret').fill(PASSWORD);
  await page.getByTestId('backup-verify').click();
  await expect(page.getByTestId('backup-verified')).toBeVisible();
  await expect(page.getByTestId('backup-summary')).toBeVisible();
  await page.getByTestId('backup-swap-confirm').check();
  await page.getByTestId('backup-swap').click();
  await expect(page.getByTestId('backup-message')).toContainText('استُبدل الدفتر');

  await page.goto('/#/settings');
  await expect(page.getByTestId('settings-business-name')).toHaveValue('بقالة النور');
});

test('the recovery key opens the file when the password is lost', async ({ page }) => {
  await seedShop(page);
  const path = await makeBackup(page);
  const key = await page.getByTestId('backup-recovery-key').innerText();

  await eraseEverything(page);

  await page.goto('/#/settings/backup');
  await page.getByTestId('backup-file').setInputFiles(path);
  await page.getByTestId('backup-mode-recovery').click();
  await page.getByTestId('backup-secret').fill(key.toLowerCase());
  await page.getByTestId('backup-verify').click();
  await expect(page.getByTestId('backup-verified')).toBeVisible();
});

test('a wrong password is refused and nothing is restored', async ({ page }) => {
  await seedShop(page);
  const path = await makeBackup(page);

  await eraseEverything(page);

  await page.goto('/#/settings/backup');
  await page.getByTestId('backup-file').setInputFiles(path);
  await page.getByTestId('backup-secret').fill('wrong-password-here');
  await page.getByTestId('backup-verify').click();
  await expect(page.getByTestId('backup-message')).toContainText('كلمة السر غير صحيحة');
  await expect(page.getByTestId('backup-verified')).toHaveCount(0);
});

test('a file that is not a backup is refused before a password is asked for', async ({ page }) => {
  await page.goto('/#/settings/backup');
  await page.getByTestId('backup-file').setInputFiles({
    name: 'notes.qyb',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('this is not a backup at all'),
  });
  await expect(page.getByTestId('backup-message')).toContainText('ليس نسخة من هذا التطبيق');
});

test('a table exports as a CSV with a byte-order mark and Arabic headers', async ({ page }) => {
  await seedShop(page);
  await page.goto('/#/settings/backup');
  const download = page.waitForEvent('download');
  await page.getByTestId('backup-download-settings-business').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^qayyed-settings-business-\d{8}-\d{4}\.csv$/);
  const path = await file.path();
  const text = readFileSync(path ?? '', 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text).toContain('الاسم');
  expect(text).toContain('بقالة النور');
});

test('the whole book exports as one JSON file', async ({ page }) => {
  await seedShop(page);
  await page.goto('/#/settings/backup');
  const download = page.waitForEvent('download');
  await page.getByTestId('backup-export-json').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^qayyed-book-\d{8}-\d{4}\.json$/);
  const path = await file.path();
  const body = JSON.parse(readFileSync(path ?? '', 'utf8')) as { format: string; stores: unknown[] };
  expect(body.format).toBe('qybook-plain/1');
  expect(body.stores.length).toBeGreaterThan(0);
});

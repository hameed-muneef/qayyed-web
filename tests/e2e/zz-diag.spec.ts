import { expect, test } from '@playwright/test';
import { openStatement } from './helpers';

test('diagnostic: what makes the statement wrap scroll at 360', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openStatement(page);
  const report = await page.evaluate(() => {
    const wrap = document.querySelector('[data-testid="statement-sheet"] .qy-a4__table-wrap') as HTMLElement;
    const wrapRect = wrap.getBoundingClientRect();
    const out: string[] = [];
    out.push('wrap client=' + wrap.clientWidth + ' scroll=' + wrap.scrollWidth);
    wrap.querySelectorAll('*').forEach((el) => {
      const rect = el.getBoundingClientRect();
      const over = Math.round(rect.right - wrapRect.right);
      if (over > 0) {
        const node = el as HTMLElement;
        out.push(
          'OVER ' +
            over +
            'px <' +
            node.tagName.toLowerCase() +
            ' class="' +
            node.className +
            '"> "' +
            (node.textContent ?? '').slice(0, 40) +
            '" w=' +
            Math.round(rect.width),
        );
      }
    });
    return out.join('\n');
  });
  console.log('DIAG\n' + report);
  expect(true).toBe(true);
});

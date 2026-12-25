import { describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import {
  liquidityFor,
  modePresets,
  postRecurringTemplate,
  recurringStore,
  type RecurringTemplate,
} from './extras';
import { recurringAlreadyPosted } from './strings';

function item(partial: Partial<CashItem> & Pick<CashItem, 'kind' | 'amountMinor' | 'currency'>): CashItem {
  return {
    id: 'x',
    category: 'مبيعات',
    note: null,
    dateIso: '2026-03-10',
    partyName: null,
    linkedEntryId: null,
    reference: null,
    cancelled: false,
    source: 'MANUAL',
    transactionType: 'cash',
    ...partial,
  };
}

describe('cashbook liquidity breakdown & presets', () => {
  it('splits drawer cash from bank/wallet transfers in integer Minor and ignores cancelled rows & other currencies', () => {
    const rows: readonly CashItem[] = [
      item({ kind: 'INCOME', amountMinor: 10000 as Minor, currency: 'SAR', transactionType: 'cash' }),
      item({ kind: 'EXPENSE', amountMinor: 2500 as Minor, currency: 'SAR', transactionType: 'cash' }),
      item({ kind: 'INCOME', amountMinor: 50000 as Minor, currency: 'SAR', transactionType: 'transfer' }),
      item({ kind: 'EXPENSE', amountMinor: 15000 as Minor, currency: 'SAR', transactionType: 'card' }),
      item({
        kind: 'INCOME',
        amountMinor: 99999 as Minor,
        currency: 'SAR',
        transactionType: 'cash',
        cancelled: true,
      }),
      item({ kind: 'INCOME', amountMinor: 88888 as Minor, currency: 'USD', transactionType: 'cash' }),
    ];

    const sar = liquidityFor(rows, 'SAR');
    expect(sar.drawerMinor).toBe(7500);
    expect(sar.nonCashMinor).toBe(35000);

    const usd = liquidityFor(rows, 'USD');
    expect(usd.drawerMinor).toBe(88888);
    expect(usd.nonCashMinor).toBe(0);
  });

  it('returns distinct everyday categories for personal vs business modes', () => {
    expect(modePresets('personal', 'EXPENSE')).toContain('مقاضي');
    expect(modePresets('business', 'EXPENSE')).toContain('بضاعة');
    expect(modePresets('personal', 'INCOME')).toContain('راتب');
    expect(modePresets('business', 'INCOME')).toContain('مبيعات يومية');
  });
});

describe('a recurring template posts once per period', () => {
  const template = (over: Partial<RecurringTemplate> = {}): RecurringTemplate => ({
    id: 'tpl-rent',
    label: 'إيجار',
    kind: 'EXPENSE',
    category: 'إيجار ومرافق',
    currency: 'SAR',
    amountMinor: 150_000 as Minor,
    method: 'cash',
    dayOfMonth: 1,
    ...over,
  });

  const collector = (): {
    drafts: string[];
    add: (draft: { readonly dateIso: string }) => { readonly ok: true };
  } => {
    const drafts: string[] = [];
    return {
      drafts,
      add: (draft) => {
        drafts.push(draft.dateIso);
        return { ok: true };
      },
    };
  };

  it('writes the money once, and a second post in the same period writes nothing', () => {
    recurringStore.set([template()]);
    const { drafts, add } = collector();

    expect(postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2026-12-05', add }).ok).toBe(
      true,
    );
    expect(drafts).toEqual(['2026-12-05']);

    // The tap whose toast was missed: the button is pressed again in the same period.
    expect(postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2026-12-05', add })).toEqual({
      ok: false,
      reason: 'already',
    });
    // A later day in the same month is still the same period.
    expect(postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2026-12-28', add })).toEqual({
      ok: false,
      reason: 'already',
    });
    expect(drafts).toEqual(['2026-12-05']);
  });

  it('posts again in the next period without being unlocked by hand', () => {
    recurringStore.set([template({ lastPostedIso: '2026-12-05' })]);
    const { drafts, add } = collector();

    expect(postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2027-01-05', add }).ok).toBe(
      true,
    );
    expect(drafts).toEqual(['2027-01-05']);
    expect(recurringStore.get()[0]!.lastPostedIso).toBe('2027-01-05');
  });

  it('does not record a post when the entry itself is refused, so the period stays open', () => {
    recurringStore.set([template()]);
    const refused = (): { readonly ok: false; readonly reason: 'amountZero' } => ({
      ok: false,
      reason: 'amountZero',
    });

    expect(
      postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2026-12-05', add: refused }),
    ).toEqual({
      ok: false,
      reason: 'amountZero',
    });
    expect(recurringStore.get()[0]!.lastPostedIso ?? null).toBeNull();

    const { drafts, add } = collector();
    expect(postRecurringTemplate({ template: recurringStore.get()[0]!, today: '2026-12-05', add }).ok).toBe(
      true,
    );
    expect(drafts).toHaveLength(1);
  });

  it('says it in one formal sentence, and says both halves of the refusal', () => {
    // The merchant reads فصحى everywhere else in the book; the refusal is the sentence the screen shows, so it is
    // asserted here rather than left to whatever the view happened to build.
    expect(recurringAlreadyPosted('إيجار')).toBe(
      'حركة «إيجار» مسجّلة بالفعل في هذه الفترة، ولا يمكن تسجيلها مرة أخرى قبل بدء الفترة التالية.',
    );
    expect(recurringAlreadyPosted('إيجار')).not.toMatch(/مش|تاني|الجاية/);
  });
});

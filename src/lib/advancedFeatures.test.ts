import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateAmountExpression, hasMathExpression } from '../components/amountCalc';
import type { Minor } from '../domain/money';
import { isDeviceKey } from '../features/backup/book';
import { computeNextBackupDue, isScheduledBackupDue, type BackupSchedule } from '../features/backup/schedule';
import {
  addQuickPreset,
  quickPresetsStore,
  removeQuickPreset,
  starterPresets,
} from '../features/cashbook/presets';
import { commitSplitPayment, validateSplitLegs } from '../features/cashbook/splitPayment';
import { cashbookStore } from '../features/cashbook/store';
import { entriesStore, partiesStore } from '../features/debts/store';
import {
  creditLimitPolicyStore,
  creditLimitsStore,
  projectCreditLimit,
  setCreditLimit,
  setCreditLimitPolicy,
} from '../features/debts/whatsapp';
import { addParty } from '../features/debts/write';
import { shouldAutoLock } from '../features/settings/autoLock';
import { recordAuditEvent, unifiedAuditStore } from './auditLog';
import {
  clearGroqApiKey,
  hasGroqApiKey,
  loadGroqApiKey,
  parseArabicVoiceEntry,
  saveGroqApiKey,
  voiceConfigStore,
} from './voiceEntry';

beforeEach(() => {
  if (typeof localStorage !== 'undefined') localStorage.clear();
  cashbookStore.set([]);
  entriesStore.set([]);
  partiesStore.set([]);
  creditLimitsStore.set({});
  creditLimitPolicyStore.set('warn');
  quickPresetsStore.set([]);
  unifiedAuditStore.set([]);
  clearGroqApiKey();
});

describe('Inline Calculator (amountCalc)', () => {
  it('evaluates operator precedence and parentheses with exact integer Minor precision', () => {
    expect(hasMathExpression('150+75×2')).toBe(true);
    expect(evaluateAmountExpression('150+75×2', 0)).toEqual({ minor: 300, plainText: '300' });
    expect(evaluateAmountExpression('(1000-250)/2', 2)).toEqual({ minor: 37500, plainText: '375' });
    // Classic IEEE-754 trap: 0.1 + 0.2 must be exact 30 minor units, never 0.30000000000000004
    expect(evaluateAmountExpression('0.1+0.2', 2)).toEqual({ minor: 30, plainText: '0.30' });
    // Arabic-Indic digits + Arabic operators
    expect(evaluateAmountExpression('١٥٠+٢٥×٢', 0)).toEqual({ minor: 200, plainText: '200' });
  });

  it('rejects division by zero, negative totals, and non-math injection attempts', () => {
    expect(evaluateAmountExpression('100/0', 2)).toBeNull();
    expect(evaluateAmountExpression('50-100', 2)).toBeNull();
    expect(evaluateAmountExpression('alert(1)', 2)).toBeNull();
  });
});

describe('Hybrid Voice-to-Entry (BYOK encryption + Arabic NLP parser)', () => {
  it('parses Arabic expense, income, and debt sentences accurately', () => {
    const exp = parseArabicVoiceEntry('صرفت 150 ريال سعودي بنزين');
    expect(exp.kind).toBe('EXPENSE');
    expect(exp.amountText).toBe('150');
    expect(exp.currency).toBe('SAR');
    expect(exp.category).toBe('مواصلات');

    const inc = parseArabicVoiceEntry('قبضت 50 ألف ريال يمني مبيعات');
    expect(inc.kind).toBe('INCOME');
    expect(inc.amountText).toBe('50000');
    expect(inc.currency).toBe('YER');
    expect(inc.category).toBe('مبيعات');

    const debt = parseArabicVoiceEntry('دين 200 دولار على أحمد صالح');
    expect(debt.kind).toBe('DEBT');
    expect(debt.debtSide).toBe('RECEIVABLE');
    expect(debt.amountText).toBe('200');
    expect(debt.currency).toBe('USD');
    expect(debt.partyName).toBe('أحمد صالح');
  });

  it('encrypts BYOK Groq key locally at rest and never stores plaintext', async () => {
    const secret = 'gsk_test_secret_key_987654321';
    const saved = await saveGroqApiKey(secret);
    expect(saved).toBe(true);
    expect(hasGroqApiKey()).toBe(true);
    // Stored payload must NOT contain the plaintext key
    const rawStored = JSON.stringify(voiceConfigStore.get());
    expect(rawStored).not.toContain(secret);
    // Decrypts cleanly on demand
    const loaded = await loadGroqApiKey();
    expect(loaded).toBe(secret);
    // Excluded from backup device keys
    expect(isDeviceKey('qy.voice.config')).toBe(true);
    // Clean delete
    clearGroqApiKey();
    expect(hasGroqApiKey()).toBe(false);
    expect(await loadGroqApiKey()).toBeNull();
  });

  it('clears stale Groq quota cache when saving a new key', async () => {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      'qy.voice.assist',
      JSON.stringify({ v: 1, data: { entries: {}, quotaDay: '2026-12-26' } }),
    );
    localStorage.setItem(
      'qy.ask.assist',
      JSON.stringify({ v: 1, data: { entries: {}, quotaDay: '2026-12-26' } }),
    );
    await saveGroqApiKey('gsk_fresh_key_123456');
    const voiceAssist = JSON.parse(localStorage.getItem('qy.voice.assist') ?? '{}') as {
      data?: { quotaDay?: unknown };
    };
    const askAssist = JSON.parse(localStorage.getItem('qy.ask.assist') ?? '{}') as {
      data?: { quotaDay?: unknown };
    };
    expect(voiceAssist.data?.quotaDay).toBeNull();
    expect(askAssist.data?.quotaDay).toBeNull();
  });
});

describe('Quick Presets', () => {
  it('creates, persists, and removes custom quick presets alongside starter templates', () => {
    expect(starterPresets('business', 'YER').length).toBeGreaterThanOrEqual(3);
    const created = addQuickPreset({
      label: 'قهوة 15',
      kind: 'EXPENSE',
      amountMinor: 1500 as Minor,
      currency: 'SAR',
      category: 'طعام وشراب',
      method: 'cash',
    });
    expect(created).not.toBeNull();
    expect(quickPresetsStore.get()).toHaveLength(1);
    removeQuickPreset(created!.id);
    expect(quickPresetsStore.get()).toHaveLength(0);
  });
});

describe('Split Payment Atomicity & Credit Limit Enforcement', () => {
  it('enforces exact Minor sum match on split legs', () => {
    const bad = validateSplitLegs(1000 as Minor, [
      { id: '1', channel: 'cash', amountMinor: 600 as Minor },
      { id: '2', channel: 'transfer', amountMinor: 300 as Minor },
    ]);
    expect(bad.ok).toBe(false);

    const good = validateSplitLegs(1000 as Minor, [
      { id: '1', channel: 'cash', amountMinor: 600 as Minor },
      { id: '2', channel: 'transfer', amountMinor: 400 as Minor },
    ]);
    expect(good.ok).toBe(true);
  });

  it('commits Cash + Credit atomically and blocks when Customer Credit Limit policy is block', async () => {
    const created = await addParty({
      name: 'مؤسسة الأمل',
      phone: '777123456',
      isCustomer: true,
      isSupplier: false,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const partyId = created.value.id;

    // Set credit limit of 500 YER and block policy
    setCreditLimit(partyId, { currency: 'YER', limitMinor: 500 as Minor });
    setCreditLimitPolicy('block');

    // Attempt split with 600 YER credit leg -> MUST refuse and write 0 cashbook rows
    const blocked = await commitSplitPayment({
      kind: 'INCOME',
      category: 'مبيعات',
      currency: 'YER',
      totalMinor: 1000 as Minor,
      dateIso: '2026-12-23',
      note: 'فاتورة 101',
      legs: [
        { id: 'a', channel: 'cash', amountMinor: 400 as Minor },
        { id: 'b', channel: 'credit', amountMinor: 600 as Minor, partyId },
      ],
    });
    expect(blocked.ok).toBe(false);
    expect(cashbookStore.get()).toHaveLength(0);
    expect(entriesStore.get()).toHaveLength(0);

    // Split with 300 YER credit leg (within 500 limit) -> commits both cash + debt atomically
    const ok = await commitSplitPayment({
      kind: 'INCOME',
      category: 'مبيعات',
      currency: 'YER',
      totalMinor: 1000 as Minor,
      dateIso: '2026-12-23',
      note: 'فاتورة 102',
      legs: [
        { id: 'a', channel: 'cash', amountMinor: 700 as Minor },
        { id: 'b', channel: 'credit', amountMinor: 300 as Minor, partyId },
      ],
    });
    expect(ok.ok).toBe(true);
    expect(cashbookStore.get()).toHaveLength(1);
    expect(cashbookStore.get()[0]?.amountMinor).toBe(700);
    expect(entriesStore.get()).toHaveLength(1);
    expect(entriesStore.get()[0]?.amountMinor).toBe(300);
  });

  it('projects 80%-99% as near and >=100% as exceeded with warn/block awareness', () => {
    const balances = [{ side: 'RECEIVABLE' as const, currency: 'YER', balance: 600 as Minor }];
    const limit = { currency: 'YER', limitMinor: 1000 as Minor };

    const near = projectCreditLimit(balances, limit, 'YER', 250 as Minor, 'block');
    expect(near.state).toBe('near');
    expect(near.blocked).toBe(false);

    const exceededWarn = projectCreditLimit(balances, limit, 'YER', 400 as Minor, 'warn');
    expect(exceededWarn.state).toBe('exceeded');
    expect(exceededWarn.blocked).toBe(false);

    const exceededBlock = projectCreditLimit(balances, limit, 'YER', 400 as Minor, 'block');
    expect(exceededBlock.state).toBe('exceeded');
    expect(exceededBlock.blocked).toBe(true);
  });
});

describe('Smart Auto-Lock, Backup Schedule & Unified Audit Log', () => {
  it('evaluates auto-lock timeouts accurately', () => {
    expect(
      shouldAutoLock({ hasPin: false, timeoutSec: 30, lastActiveAt: 0, hiddenSince: null, now: 60_000 }),
    ).toBe(false);
    expect(
      shouldAutoLock({ hasPin: true, timeoutSec: -1, lastActiveAt: 0, hiddenSince: 0, now: 999_999 }),
    ).toBe(false);
    expect(
      shouldAutoLock({ hasPin: true, timeoutSec: 0, lastActiveAt: 1000, hiddenSince: 2000, now: 2000 }),
    ).toBe(true);
    expect(
      shouldAutoLock({ hasPin: true, timeoutSec: 60, lastActiveAt: 1000, hiddenSince: null, now: 50_000 }),
    ).toBe(false);
    expect(
      shouldAutoLock({ hasPin: true, timeoutSec: 60, lastActiveAt: 1000, hiddenSince: null, now: 62_000 }),
    ).toBe(true);
  });

  it('computes scheduled backup next due timestamps', () => {
    const base = 1_700_000_000_000;
    const daily = computeNextBackupDue('daily', base)!;
    const weekly = computeNextBackupDue('weekly', base)!;
    expect(daily - base).toBe(86_400_000);
    expect(weekly - base).toBe(7 * 86_400_000);

    const sched: BackupSchedule = {
      cadence: 'daily',
      folderName: 'Backups',
      lastRunAt: base,
      nextDueAt: daily,
      updatedAt: base,
    };
    expect(isScheduledBackupDue(sched, base + 1000)).toBe(false);
    expect(isScheduledBackupDue(sched, daily)).toBe(true);
  });

  it('appends immutable events to unifiedAuditStore', () => {
    recordAuditEvent({
      area: 'cashbook',
      action: 'CREATE',
      entityId: 'c1',
      summary: 'إضافة دخل تجريبي',
      after: '{"amountMinor":500}',
    });
    recordAuditEvent({
      area: 'cashbook',
      action: 'CANCEL',
      entityId: 'c1',
      summary: 'إلغاء دخل تجريبي',
      before: '{"amountMinor":500}',
      after: 'ملغي',
    });
    const events = unifiedAuditStore.get();
    expect(events).toHaveLength(2);
    expect(events[0]?.action).toBe('CREATE');
    expect(events[1]?.action).toBe('CANCEL');
  });
});

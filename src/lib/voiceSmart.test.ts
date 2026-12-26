import { describe, expect, it } from 'vitest';
import { exponentOf } from '../domain/currencies';
import { parseAmount, type Minor } from '../domain/money';
import type { CashItem, LedgerEntry, Party } from '../domain/types';

const yerMinor = (text: string): Minor => parseAmount(text, exponentOf('YER'))!;
import { parseArabicVoiceEntry } from './voiceEntry';
import {
  applyLocalVoiceLearning,
  checkAmountAnomaly,
  detectSplitProposal,
  extractVoiceDueDate,
  inspectPartyLedgerContext,
  parseBatchVoiceEntries,
  type VoiceLearningMap,
} from './voiceSmart';

describe('1) Auto-split payment detection from single spoken sentence', () => {
  it('computes exact paid-now + credit legs in Minor units for a sale', () => {
    const parsed = parseArabicVoiceEntry('بعت لأحمد بضاعة بـ 50 ألف دفع 30 ألف كاش والباقي دين', {
      knownParties: ['أحمد'],
    });
    const proposal = detectSplitProposal(parsed, 'YER');
    expect(proposal).not.toBeNull();
    expect(proposal!.kind).toBe('INCOME');
    expect(proposal!.totalText).toBe('50000');
    expect(proposal!.paidNowText).toBe('30000');
    expect(proposal!.creditText).toBe('20000');
    expect(proposal!.paidChannel).toBe('cash');
    expect(proposal!.partyName).toBe('أحمد');
  });

  it('detects purchase split with transfer channel for a supplier', () => {
    const parsed = parseArabicVoiceEntry(
      'اشتريت بضاعة بـ 20000 دفعت منها 15000 حوالة والباقي دين للمورد سالم',
    );
    const proposal = detectSplitProposal(parsed, 'YER');
    expect(proposal).not.toBeNull();
    expect(proposal!.kind).toBe('EXPENSE');
    expect(proposal!.totalText).toBe('20000');
    expect(proposal!.paidNowText).toBe('15000');
    expect(proposal!.creditText).toBe('5000');
    expect(proposal!.paidChannel).toBe('transfer');
  });

  it('does not invent a split when paid amount >= total', () => {
    const parsed = parseArabicVoiceEntry('بعت لأحمد بـ 5000 ودفع لي 5000');
    expect(detectSplitProposal(parsed, 'YER')).toBeNull();
  });
});

describe('2) Ledger-aware party context and overpayment guard', () => {
  const parties: Party[] = [
    {
      id: 'p-salem',
      name: 'سالم الحميري',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'p-khaled',
      name: 'خالد المورد',
      phone: null,
      isCustomer: false,
      isSupplier: true,
      archivedAt: null,
      createdAt: 2,
    },
  ];

  const entries: LedgerEntry[] = [
    {
      id: 'e-1',
      reference: 'D-000001',
      type: 'DEBT',
      partyId: 'p-salem',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: yerMinor('20000'),
      entryDate: '2026-12-01',
      dueDate: null,
      description: 'بضاعة',
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user',
      purpose: '',
      createdAt: 100,
    },
    {
      id: 'e-2',
      reference: 'D-000002',
      type: 'DEBT',
      partyId: 'p-khaled',
      side: 'PAYABLE',
      currency: 'YER',
      amountMinor: yerMinor('50000'),
      entryDate: '2026-12-02',
      dueDate: null,
      description: 'توريد',
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user',
      purpose: '',
      createdAt: 200,
    },
  ];

  it('infers PAYABLE payment when outgoing handover names a supplier with an open payable balance', () => {
    const parsed = parseArabicVoiceEntry('أديت لخالد المورد 10000', {
      knownParties: ['سالم الحميري', 'خالد المورد'],
    });
    expect(parsed.kind).toBeNull();
    const insight = inspectPartyLedgerContext(parsed, parties, entries, 'YER');
    expect(insight).not.toBeNull();
    expect(insight!.suggestedKind).toBe('PAYMENT');
    expect(insight!.suggestedSide).toBe('PAYABLE');
    expect(insight!.contextNote).toContain('خالد المورد');
    expect(insight!.overpaymentWarning).toBeNull();
  });

  it('warns on overpayment when spoken payment exceeds the party open balance', () => {
    const parsed = parseArabicVoiceEntry('سالم الحميري سدد 35000', {
      knownParties: ['سالم الحميري'],
    });
    const insight = inspectPartyLedgerContext(parsed, parties, entries, 'YER');
    expect(insight).not.toBeNull();
    expect(insight!.overpaymentWarning).not.toBeNull();
    expect(insight!.overpaymentWarning).toContain('أكبر من الرصيد المتبقي');
  });

  it('never suggests a debt payment when the party has zero open balance', () => {
    const parsed = parseArabicVoiceEntry('أديت للعميل سالم الحميري 5000', {
      knownParties: ['سالم الحميري'],
    });
    const insight = inspectPartyLedgerContext(parsed, parties, [], 'YER');
    expect(insight!.suggestedKind).toBeNull();
  });
});

describe('3) On-device personal voice habit learning', () => {
  it('fills category and consistent payment method from user learned map without overriding explicit speech', () => {
    const map: VoiceLearningMap = {
      مغسله: { category: 'خدمات خاصة', method: 'wallet', kind: 'EXPENSE', count: 3, updatedAt: 1000 },
    };

    const parsed = parseArabicVoiceEntry('صرفت 2500 مغسلة');
    expect(parsed.category).toBeNull();
    expect(parsed.method).toBeNull();

    const enriched = applyLocalVoiceLearning(parsed, map);
    expect(enriched.parsed.category).toBe('خدمات خاصة');
    expect(enriched.parsed.method).toBe('wallet');
    expect(enriched.learnedNote).toContain('عاداتك السابقة');

    // When the user explicitly says «كاش», learned wallet never overrides explicit speech.
    const explicitCash = parseArabicVoiceEntry('صرفت 2500 مغسلة كاش');
    const enrichedExplicit = applyLocalVoiceLearning(explicitCash, map);
    expect(enrichedExplicit.parsed.method).toBe('cash');
  });
});

describe('4) Multi-entry batch voice parsing', () => {
  it('splits a list of spoken expenses into separate editable items inheriting kind and currency', () => {
    const batch = parseBatchVoiceEntries('صرفت 2000 بنزين و3000 غداء و1500 قهوة ريال يمني', 'YER');
    expect(batch).not.toBeNull();
    expect(batch).toHaveLength(3);
    expect(batch![0]!.kind).toBe('EXPENSE');
    expect(batch![0]!.amountText).toBe('2000');
    expect(batch![0]!.category).toBe('مواصلات');
    expect(batch![1]!.kind).toBe('EXPENSE');
    expect(batch![1]!.amountText).toBe('3000');
    expect(batch![1]!.category).toBe('طعام وشراب');
    expect(batch![2]!.amountText).toBe('1500');
  });

  it('handles mixed income and expense in one sentence', () => {
    const batch = parseBatchVoiceEntries('استلمت 5000 مبيعات وصرفت 1000 بنزين', 'YER');
    expect(batch).not.toBeNull();
    expect(batch).toHaveLength(2);
    expect(batch![0]!.kind).toBe('INCOME');
    expect(batch![0]!.amountText).toBe('5000');
    expect(batch![1]!.kind).toBe('EXPENSE');
    expect(batch![1]!.amountText).toBe('1000');
  });

  it('never mistakenly batches a single compound number or a split sale', () => {
    expect(parseBatchVoiceEntries('دفعت ثلاثة آلاف وخمسمائة إيجار', 'YER')).toBeNull();
    expect(parseBatchVoiceEntries('بعت لأحمد بضاعة بـ 50 ألف دفع 30 ألف كاش والباقي دين', 'YER')).toBeNull();
  });
});

describe('5) Debt due-date extraction and unusual-amount anomaly alert', () => {
  it('extracts relative and end-of-month Arabic due dates accurately', () => {
    expect(extractVoiceDueDate('دين على أحمد 20 ألف يسدد بكرة', '2026-12-10')).toBe('2026-12-11');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف يسدد بعد أسبوع', '2026-12-10')).toBe('2026-12-17');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف بعد 5 أيام', '2026-12-10')).toBe('2026-12-15');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف بعد ثلاثة أيام', '2026-12-10')).toBe('2026-12-13');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف آخر الشهر', '2026-12-10')).toBe('2026-12-31');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف بعد شهر', '2026-12-01')).toBe('2026-12-31');
    expect(extractVoiceDueDate('دين على أحمد 20 ألف', '2026-12-10')).toBeNull();
  });

  it('warns when spoken amount is >= 5x historical category average (extra-zero slip)', () => {
    const history: CashItem[] = [
      {
        id: '1',
        kind: 'EXPENSE',
        source: 'MANUAL',
        category: 'مواصلات',
        currency: 'YER',
        amountMinor: yerMinor('2000'),
        dateIso: '2026-12-01',
        note: 'بنزين',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
      {
        id: '2',
        kind: 'EXPENSE',
        source: 'MANUAL',
        category: 'مواصلات',
        currency: 'YER',
        amountMinor: yerMinor('2500'),
        dateIso: '2026-12-05',
        note: 'بنزين',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
      {
        id: '3',
        kind: 'EXPENSE',
        source: 'MANUAL',
        category: 'مواصلات',
        currency: 'YER',
        amountMinor: yerMinor('1500'),
        dateIso: '2026-12-09',
        note: 'بنزين',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
    ];

    // Normal amount -> no alert
    expect(
      checkAmountAnomaly({
        items: history,
        kind: 'EXPENSE',
        category: 'مواصلات',
        currency: 'YER',
        amountText: '3000',
      }),
    ).toBeNull();

    // Extra-zero slip (20,000 vs 2,000 average = 10x) -> triggers alert!
    const alert = checkAmountAnomaly({
      items: history,
      kind: 'EXPENSE',
      category: 'مواصلات',
      currency: 'YER',
      amountText: '20000',
    });
    expect(alert).not.toBeNull();
    expect(alert!.averageMinor).toBe(yerMinor('2000'));
    expect(alert!.message).toContain('الأصفار');
  });
});

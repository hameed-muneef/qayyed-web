import { describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import { whatsappPhoneLink } from '../../lib/share';
import { buildPaymentReceiptText, buildReminderMessage, creditLimitState } from './whatsapp';

describe('debts WhatsApp reminders, receipts & credit limits', () => {
  it('evaluates credit limit states with integer Minor math', () => {
    const limit = { currency: 'SAR', limitMinor: 100000 as Minor };
    expect(creditLimitState([], limit)).toBe('ok');
    expect(creditLimitState([{ side: 'RECEIVABLE', currency: 'SAR', balance: 50000 as Minor }], limit)).toBe(
      'ok',
    );
    expect(creditLimitState([{ side: 'RECEIVABLE', currency: 'SAR', balance: 80000 as Minor }], limit)).toBe(
      'near',
    );
    expect(creditLimitState([{ side: 'RECEIVABLE', currency: 'SAR', balance: 100001 as Minor }], limit)).toBe(
      'exceeded',
    );
    // Ignores payable side or mismatched currency
    expect(creditLimitState([{ side: 'PAYABLE', currency: 'SAR', balance: 500000 as Minor }], limit)).toBe(
      'ok',
    );
    expect(creditLimitState([], undefined)).toBe('none');
  });

  it('formats distinct reminder messages for business and personal modes', () => {
    const biz = buildReminderMessage({
      mode: 'business',
      partyName: 'سالم',
      businessName: 'بقالة الخير',
      receivables: [{ currency: 'SAR', amountMinor: 25000 as Minor }],
      overdueCount: 1,
    });
    expect(biz).toContain('بقالة الخير');
    expect(biz).toContain('سالم');
    expect(biz).toContain('مستحق السداد');

    const personal = buildReminderMessage({
      mode: 'personal',
      partyName: 'خالد',
      businessName: '',
      receivables: [{ currency: 'SAR', amountMinor: 15000 as Minor }],
    });
    expect(personal).toContain('السلام عليكم خالد');
    expect(personal).toContain('حبيت أذكّرك');
  });

  it('builds a clean Arabic payment receipt and formats direct phone WhatsApp links', () => {
    const receipt = buildPaymentReceiptText({
      mode: 'business',
      businessName: 'متجر السلام',
      partyName: 'أحمد',
      reference: 'QY-42',
      dateIso: '2026-03-15',
      amountMinor: 50000 as Minor,
      currency: 'SAR',
      side: 'RECEIVABLE',
      note: 'دفعة أولى',
    });
    expect(receipt).toContain('إيصال سداد — متجر السلام');
    expect(receipt).toContain('QY-42');
    expect(receipt).toContain('استلام دفعة من: أحمد');
    expect(receipt).toContain('دفعة أولى');

    expect(whatsappPhoneLink('+967 777-123-456', 'مرحبًا')).toContain('https://wa.me/967777123456?text=');
    expect(whatsappPhoneLink(null, 'مرحبًا')).toContain('https://wa.me/?text=');
  });
});

import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Minor } from '../../domain/money';
import { buildCashbookCsvBlob, buildCashbookSummaryText, pdfFileName, shareExportFile } from './exportFiles';

describe('cashbook exportFiles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats pdf file name with date', () => {
    expect(pdfFileName('2026-04-12')).toBe('دفتر-الصندوق-2026-04-12.pdf');
  });

  it('builds a UTF-8 CSV blob', () => {
    const blob = buildCashbookCsvBlob([]);
    expect(blob.type).toContain('text/csv');
    expect(blob.size).toBeGreaterThan(0);
  });

  it('builds summary text using full Arabic currency names', () => {
    const text = buildCashbookSummaryText({
      currency: 'YER',
      today: '2026-04-12',
      netMinor: 5100 as Minor,
      collectedMinor: 0 as Minor,
      settledMinor: 0 as Minor,
      inMinor: 5450 as Minor,
      outMinor: 350 as Minor,
      drawerMinor: 3600 as Minor,
      nonCashMinor: 1500 as Minor,
    });
    expect(text).toContain('ريال يمني');
    expect(text).not.toContain('YER');
    expect(text).toContain('الصافي:');
    expect(text).toContain('نقداً:');
    expect(text).toContain('بنك:');
  });

  it('returns shared when Web Share API supports files', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { share: shareMock, canShare: canShareMock });

    const outcome = await shareExportFile({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      fileName: 'cashbook-2026-04-12.pdf',
      title: 'تقرير الصندوق',
      text: 'ملخص',
    });

    expect(outcome).toBe('shared');
    expect(canShareMock).toHaveBeenCalledTimes(1);
    expect(shareMock).toHaveBeenCalledTimes(1);
  });

  it('returns cancelled on AbortError from Web Share API', async () => {
    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    vi.stubGlobal('navigator', {
      share: vi.fn().mockRejectedValue(abort),
      canShare: vi.fn().mockReturnValue(true),
    });

    const outcome = await shareExportFile({
      blob: new Blob(['csv'], { type: 'text/csv' }),
      fileName: 'cashbook-2026-04-12.csv',
      title: 'تقرير الصندوق',
      text: 'ملخص',
    });

    expect(outcome).toBe('cancelled');
  });

  it('returns unsupported when navigator.canShare rejects files', async () => {
    vi.stubGlobal('navigator', {
      share: vi.fn(),
      canShare: vi.fn().mockReturnValue(false),
    });

    const outcome = await shareExportFile({
      blob: new Blob(['csv'], { type: 'text/csv' }),
      fileName: 'cashbook-2026-04-12.csv',
      title: 'تقرير الصندوق',
      text: 'ملخص',
    });

    expect(outcome).toBe('unsupported');
  });

  it('returns unsupported gracefully on NotAllowedError (e.g. iframe policy) and strips charset from MIME', async () => {
    const blocked = new Error('Permission denied');
    blocked.name = 'NotAllowedError';
    const shareMock = vi.fn().mockRejectedValue(blocked);
    const canShareMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { share: shareMock, canShare: canShareMock });

    const outcome = await shareExportFile({
      blob: new Blob(['csv'], { type: 'text/csv;charset=utf-8' }),
      fileName: 'cashbook-2026-04-12.csv',
      title: 'تقرير الصندوق',
      text: 'ملخص',
    });

    expect(outcome).toBe('unsupported');
    const sharedArg = shareMock.mock.calls[0]?.[0] as { files: File[] };
    expect(sharedArg.files[0]?.type).toBe('text/csv');
  });

  it('transliterates Arabic filenames passed to Web Share API to avoid WhatsApp mojibake', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { share: shareMock, canShare: canShareMock });

    const outcome = await shareExportFile({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      fileName: 'كشف-حساب-علي-2026-12-30.pdf',
      title: 'كشف حساب — علي',
      text: 'ملخص',
    });

    expect(outcome).toBe('shared');
    const sharedArg = shareMock.mock.calls[0]?.[0] as { files: File[] };
    expect(sharedArg.files[0]?.name).toBe('kshf-hsab-aly-2026-12-30.pdf');
  });
});

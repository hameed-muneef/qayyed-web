import { describe, expect, it } from 'vitest';
import { arabicFileStem, asciiFileName, asciiFileStem } from './fileNames';
import { saveNote, type SaveOutcome } from './download';

describe('a file name he can read in his own file manager', () => {
  it('keeps Arabic and joins the words with dashes', () => {
    expect(arabicFileStem('محمد الصبري')).toBe('محمد-الصبري');
    expect(arabicFileStem('كشف حساب محمد الصبري 2026-12-28')).toBe('كشف-حساب-محمد-الصبري-2026-12-28');
  });

  it('drops characters a file system would refuse instead of keeping them', () => {
    expect(arabicFileStem('شركة/العالي * 2026')).toBe('شركة-العالي-2026');
    expect(arabicFileStem('   ')).toBe('قيّد');
  });

  it('still transliterates for the browser, where Chrome drops a name it cannot render', () => {
    expect(asciiFileStem('محمد الصبري')).toMatch(/^[A-Za-z0-9-]+$/);
  });

  it('gives the browser the same document under an ASCII name, extension kept', () => {
    expect(asciiFileName('كشف-حساب-بقانة-البركة-2026-12-28.pdf')).toBe(
      'kshf-hsab-bqanh-albrkh-2026-12-28.pdf',
    );
    expect(asciiFileName('تقرير-الجرد-والإغلاق-EGP-2026-12-28.pdf')).toBe(
      'tqryr-aljrd-walaghlaq-egp-2026-12-28.pdf',
    );
    expect(asciiFileName('نسخة-قيّد-20261230-1502.qyb')).toBe('nskhh-qyd-20261230-1502.qyb');
    expect(asciiFileName('notes')).toBe('notes');
  });
});

describe('a save reports what the device actually holds', () => {
  const saved = (outcome: SaveOutcome): string => saveNote(outcome, 'كشف الحساب PDF').text;

  it('names the file and the folder when the write landed', () => {
    const text = saved({
      ok: true,
      fileName: 'كشف-حساب-محمد-الصبري-2026-12-28.pdf',
      where: 'Download/qayyed',
      reason: null,
    });
    expect(text).toContain('كشف-حساب-محمد-الصبري-2026-12-28.pdf');
    expect(text).toContain('Download/qayyed');
  });

  it('never claims a folder when the write failed, and says why', () => {
    const text = saved({
      ok: false,
      fileName: 'كشف-حساب.pdf',
      where: null,
      reason: 'the file on disk is 0 bytes, not 4096',
    });
    expect(text).toContain('تعذّر');
    expect(text).toContain('0 bytes');
    expect(text).not.toContain('Download/qayyed');
  });

  it('does not print an internal reference in place of the name', () => {
    const text = saved({
      ok: true,
      fileName: 'تقرير-الجرد-والإغلاق-EGP-2026-12-28.pdf',
      where: 'Download/qayyed',
      reason: null,
    });
    expect(text).not.toMatch(/#QYD-/);
  });
});

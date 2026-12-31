import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Handing a file to the phone, proven without a phone.
 *
 * The real WebView has no navigator.share (the device checkup recorded hasShare:false), which is why the statement went
 * out as a message with no PDF. These tests hold the native path: the file is written to the cache directory, the
 * chooser is asked whether it can take a file, and only then is it opened - with the content URI of that file.
 */
const share = {
  canShare: vi.fn(async (): Promise<{ value: boolean }> => ({ value: true })),
  share: vi.fn(async (): Promise<void> => undefined),
};
const filesystem = {
  writeFile: vi.fn(async (options: { path: string; data: string }): Promise<{ uri: string }> => ({
    uri: 'file:///cache/' + options.path,
  })),
};
const capacitor = { isNativePlatform: vi.fn(() => true) };

vi.mock('@capacitor/core', () => ({ Capacitor: capacitor }));
vi.mock('@capacitor/share', () => ({ Share: share }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: filesystem, Directory: { Cache: 'CACHE' } }));

const { shareFileNatively, canShareFilesNatively } = await import('./nativeShare');

const input = {
  blob: new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }),
  fileName: 'qayyed-statement-mhmd.pdf',
  title: 'كشف حساب — محمد',
  text: 'كشف حساب',
};

describe('sharing a file on the phone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capacitor.isNativePlatform.mockReturnValue(true);
    share.canShare.mockResolvedValue({ value: true });
    share.share.mockResolvedValue(undefined);
  });

  it('writes the file and hands the chooser its content URI', async () => {
    const outcome = await shareFileNatively(input);
    expect(outcome).toBe('shared');
    expect(filesystem.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'shared/qayyed-statement-mhmd.pdf',
        directory: 'CACHE',
        recursive: true,
      }),
    );
    const written = filesystem.writeFile.mock.calls[0]?.[0] as { data: string };
    expect(Buffer.from(written.data, 'base64').toString('utf8')).toBe('%PDF-1.4 test');
    expect(share.share).toHaveBeenCalledWith(
      expect.objectContaining({
        files: ['file:///cache/shared/qayyed-statement-mhmd.pdf'],
        title: 'كشف حساب — محمد',
      }),
    );
  });

  it('says a phone that cannot share files cannot share files', async () => {
    share.canShare.mockResolvedValue({ value: false });
    expect(await shareFileNatively(input)).toBe('unsupported');
    expect(share.share).not.toHaveBeenCalled();
  });

  it('treats a dismissed chooser as cancelled, not as sent', async () => {
    share.share.mockRejectedValue(new Error('Share canceled'));
    expect(await shareFileNatively(input)).toBe('cancelled');
  });

  it('does not claim success when the write fails', async () => {
    filesystem.writeFile.mockRejectedValueOnce(new Error('no space'));
    expect(await shareFileNatively(input)).toBe('failed');
    expect(share.share).not.toHaveBeenCalled();
  });

  it('is unsupported in a browser, where the browser share call is used instead', async () => {
    capacitor.isNativePlatform.mockReturnValue(false);
    expect(canShareFilesNatively()).toBe(false);
    expect(await shareFileNatively(input)).toBe('unsupported');
    expect(filesystem.writeFile).not.toHaveBeenCalled();
  });

  it('keeps the file inside the cache directory even if the name carries a path', async () => {
    await shareFileNatively({ ...input, fileName: '../../etc/passwd.pdf' });
    expect(filesystem.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'shared/passwd.pdf' }));
  });

  it('hands over the Arabic name the merchant reads, not a transliteration of it', async () => {
    // His words: «لما يصل للواتساب بيتخرّب الاسم». The name the chooser receives is the name the file was saved with.
    await shareFileNatively({ ...input, fileName: 'كشف-حساب-علي-2026-12-30.pdf' });
    expect(filesystem.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'shared/كشف-حساب-علي-2026-12-30.pdf' }),
    );
    expect(share.share).toHaveBeenCalledWith(
      expect.objectContaining({
        files: ['file:///cache/shared/كشف-حساب-علي-2026-12-30.pdf'],
      }),
    );
  });

  it('gives every document kind the same Arabic name it is saved with', async () => {
    // The six kinds he exports. Each name is built by its own feature; the share copy must not change a letter of it.
    const names = [
      'كشف-حساب-محمد-علي-2026-12-31.pdf',
      'إغلاق-اليوم-2026-12-31.pdf',
      'ميزانية-ديسمبر-2026.pdf',
      'أعمار-الديون-2026-12-31.xlsx',
      'دفتر-الصندوق-2026-12-31.pdf',
      'سند-قبض-محمد-2026-12-31.pdf',
      'سند-قبض-محمد-2026-12-31.png',
    ];
    for (const fileName of names) {
      vi.clearAllMocks();
      capacitor.isNativePlatform.mockReturnValue(true);
      share.canShare.mockResolvedValue({ value: true });
      share.share.mockResolvedValue(undefined);
      const outcome = await shareFileNatively({ ...input, fileName });
      expect(outcome, fileName).toBe('shared');
      expect(filesystem.writeFile, fileName).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'shared/' + fileName }),
      );
      expect(share.share, fileName).toHaveBeenCalledWith(
        expect.objectContaining({ files: ['file:///cache/shared/' + fileName] }),
      );
    }
  });

  it('keeps the Arabic name the save path would keep, letter for letter', async () => {
    const { phoneFileName } = await import('./fileNames');
    for (const name of ['كشف-حساب-علي-2026-12-30.pdf', 'سند-قبض-محمد 2026-12-31.png']) {
      expect(phoneFileName(name), name).toBe(name);
    }
    // Only separators and reserved symbols are removed; the Arabic is never transliterated.
    expect(phoneFileName('../etc/passwd.pdf')).toBe('passwd.pdf');
    expect(phoneFileName('كشف/حساب.pdf')).toBe('حساب.pdf');
    expect(phoneFileName('')).toBe('قيّد');
  });
});

/**
 * Handing a file to the phone, so the merchant can actually open it afterwards.
 *
 * In a browser a download anchor is the right tool: the browser owns the Downloads folder. Inside the Android WebView it
 * is not - the anchor asks the activity for a DownloadListener, and this app installs none, so the click is accepted and
 * nothing lands anywhere. That is a save button that does nothing, which is worse than one that refuses.
 *
 * So on the phone the bytes go through Capacitor's Filesystem into the public Documents folder, which a file manager
 * shows and which survives the app's cache being cleared. In the browser nothing changes. The caller gets the truth back:
 * where the file went, or that it went nowhere.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

interface FilesBridge {
  saveToDownloads(options: {
    fileName: string;
    mimeType: string;
    data: string;
  }): Promise<{ uri: string; where: string }>;
}

/** The app's own tiny native plugin: MediaStore Downloads, where another app may actually open the file. */
const QayyedFiles = registerPlugin<FilesBridge>('QayyedFiles');

/** Where a saved file ended up: a folder the merchant can open, or nowhere. */
export interface SaveOutcome {
  readonly ok: boolean;
  /** The folder, in words a person can act on: «Documents/qayyed». Null in the browser, where the browser owns it. */
  readonly where: string | null;
  /** Why it did not land, when it did not. */
  readonly reason: string | null;
}

/** The folder inside Documents that the app writes to, so its files are findable and not mixed with the phone's own. */
export const EXPORT_FOLDER = 'qayyed';

function toBase64(bytes: Uint8Array): string {
  // Chunked: a statement PDF is hundreds of kilobytes and spreading it into one call overflows the argument list.
  const chunk = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export async function saveBytes(bytes: Uint8Array, fileName: string, mimeType: string): Promise<SaveOutcome> {
  // The device's own filesystem is tried first, and the browser anchor is the fallback - not the other way round. Only a
  // page that is really the web goes to the anchor, and if the write itself fails the caller is told, because an anchor
  // download inside the WebView accepts the click and writes nothing.
  const platform = ((): string => {
    try {
      return Capacitor.getPlatform();
    } catch {
      return 'web';
    }
  })();
  if (platform !== 'web') {
    const encoded = toBase64(bytes);
    // MediaStore Downloads first: a file written into the app's own Documents folder is owned by the app with mode
    // -rw-------, so a file manager can list it and then fail to open it. That is the same lie as a save that writes
    // nothing, one layer deeper.
    try {
      const saved = await QayyedFiles.saveToDownloads({ fileName, mimeType, data: encoded });
      return { ok: true, where: saved.where, reason: null };
    } catch {
      /* the plugin may be missing on an older install: the app's own folder is still better than nothing */
    }
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      await Filesystem.writeFile({
        path: EXPORT_FOLDER + '/' + fileName,
        data: encoded,
        directory: Directory.Documents,
        recursive: true,
      });
      return { ok: true, where: 'Documents/' + EXPORT_FOLDER, reason: null };
    } catch (error) {
      // Falling through to the anchor would report a save that cannot happen on this platform: say so instead.
      return {
        ok: false,
        where: null,
        reason: error instanceof Error ? error.message : 'تعذّر حفظ الملف على الجهاز',
      };
    }
  }

  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked later: revoking immediately cancels the download on some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { ok: true, where: null, reason: null };
}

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
import { asciiFileName } from './fileNames';

interface FilesBridge {
  saveToDownloads(options: {
    fileName: string;
    mimeType: string;
    data: string;
  }): Promise<{ uri: string; where: string; fileName?: string }>;
}

/** The app's own tiny native plugin: MediaStore Downloads, where another app may actually open the file. */
const QayyedFiles = registerPlugin<FilesBridge>('QayyedFiles');

/** Keeps Arabic letters and safe characters while stripping path separators and OS-reserved symbols. */
function safeExportFileName(fileName: string): string {
  const cleaned = [...fileName.trim()]
    .filter((ch) => ch.charCodeAt(0) >= 32 && !/[<>:"/\\|?*]/.test(ch))
    .join('')
    .replace(/\.\.+/g, '.')
    .replace(/^\.+/, '')
    .trim();
  return cleaned === '' ? 'قيّد' : cleaned;
}

/** Where a saved file ended up: a folder the merchant can open, or nowhere. */
export interface SaveOutcome {
  readonly ok: boolean;
  /** The name the file carries on disk, exactly as the merchant will see it in his file manager. */
  readonly fileName: string;
  /** The folder, in words a person can act on: «Documents/qayyed». Null in the browser, where the browser owns it. */
  readonly where: string | null;
  /** Why it did not land, when it did not. */
  readonly reason: string | null;
}

/** The folder the app writes into, so its files are findable and not mixed with the phone's own. */
export const EXPORT_FOLDER = 'Download/qayyed';

/** The same folder as a path relative to the shared storage root, for Capacitor's ExternalStorage. */
const EXPORT_FOLDER_PATH = 'Download/qayyed/';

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
  const finalName = safeExportFileName(fileName);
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
    let firstReason = '';
    // MediaStore Downloads first: a file written into the app's own Documents folder is owned by the app with mode
    // -rw-------, so a file manager can list it and then fail to open it. That is the same lie as a save that writes
    // nothing, one layer deeper.
    try {
      const saved = await QayyedFiles.saveToDownloads({ fileName: finalName, mimeType, data: encoded });
      // The name the phone actually gave the file, which is what the merchant will see and search for.
      return { ok: true, fileName: saved.fileName ?? finalName, where: saved.where, reason: null };
    } catch (error) {
      firstReason = error instanceof Error ? error.message : String(error);
    }
    // The public Download folder through Capacitor, which is still a folder a file manager shows. The file is read back
    // and its size checked: a write that returns without the bytes on disk is a failed save, and it is reported as one.
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const path = EXPORT_FOLDER_PATH + finalName;
      await Filesystem.writeFile({
        path,
        data: encoded,
        directory: Directory.ExternalStorage,
        recursive: true,
      });
      const stat = await Filesystem.stat({ path, directory: Directory.ExternalStorage });
      if (stat.size !== bytes.length) {
        throw new Error('the file on disk is ' + String(stat.size) + ' bytes, not ' + String(bytes.length));
      }
      return { ok: true, fileName: finalName, where: EXPORT_FOLDER, reason: null };
    } catch (error) {
      const secondReason = error instanceof Error ? error.message : String(error);
      // Never fall through to the app's private folder: a file the merchant cannot open is not a saved file.
      return {
        ok: false,
        fileName: finalName,
        where: null,
        reason: firstReason === '' ? secondReason : firstReason + ' / ' + secondReason,
      };
    }
  }

  const downloadName = asciiFileName(finalName);
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  // Browsers and WhatsApp Web/Desktop can decode raw UTF-8 Arabic download names as Latin-1 mojibake.
  link.download = downloadName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked later: revoking immediately cancels the download on some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { ok: true, fileName: downloadName, where: null, reason: null };
}

/**
 * The sentence a save reports, built from what the device actually said.
 *
 * He could not find a file the app had told him about, because the sentence named an internal reference (#QYD-…) and
 * not the file. So the sentence names the file by the name it carries on disk and the folder it is in, and when the
 * write failed it says it failed instead of naming a folder that holds nothing.
 */
export function saveNote(saved: SaveOutcome, label: string): { text: string; tone: 'ok' | 'error' } {
  if (!saved.ok) {
    return { text: `تعذّر حفظ ${label}: ${saved.reason ?? 'ما في ملف محفوظ'}.`, tone: 'error' };
  }
  return {
    text:
      saved.where !== null
        ? `تم حفظ «${saved.fileName}» في مجلد ${saved.where} في هاتفك.`
        : `تم تنزيل «${saved.fileName}».`,
    tone: 'ok',
  };
}

/**
 * Handing a file to the phone's own share sheet, on a phone.
 *
 * The browser's navigator.share does not exist inside the Android WebView, which is why a statement shared from the app
 * arrived as a WhatsApp text message with no PDF attached. On a device the file is written to the app's cache directory
 * and handed to the system chooser as a content URI, so WhatsApp receives the document itself.
 *
 * Everything here answers a single question for its caller: did the phone take the file. 'unsupported' means this phone
 * cannot share a file at all, and the caller must say so and save the file instead of pretending it was sent.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { phoneFileName } from './fileNames';

export type NativeShareOutcome = 'shared' | 'cancelled' | 'unsupported' | 'failed';

/** True on a phone, where the browser's own share call is absent. */
export function canShareFilesNatively(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** The file's bytes as base64, which is the shape the filesystem plugin writes. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * Write the file where the system chooser can read it, then open the chooser.
 *
 * A file name with a slash or a path separator would land outside the cache directory, so it is reduced to its last
 * segment before it is written.
 */
export async function shareFileNatively(input: {
  readonly blob: Blob;
  readonly fileName: string;
  readonly title: string;
  readonly text: string;
}): Promise<NativeShareOutcome> {
  if (!canShareFilesNatively()) return 'unsupported';
  // The share copy carries the same Arabic name as the saved one: a merchant who opens WhatsApp must see the name he
  // would say out loud, not a transliteration of it. Only path separators and reserved symbols are removed.
  const safeName = phoneFileName(input.fileName, 'مستند');
  try {
    const data = await blobToBase64(input.blob);
    const written = await Filesystem.writeFile({
      path: 'shared/' + safeName,
      data,
      directory: Directory.Cache,
      recursive: true,
    });
    const availability = await Share.canShare();
    if (!availability.value) return 'unsupported';
    await Share.share({
      title: input.title,
      text: input.text,
      files: [written.uri],
      dialogTitle: input.title,
    });
    return 'shared';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // The chooser being dismissed is not a failure, and the merchant must not be told a file went somewhere it did not.
    if (/cancel/i.test(message)) return 'cancelled';
    return 'failed';
  }
}

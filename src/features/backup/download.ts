/**
 * Handing a file to the phone: save it, share it, or take one back.
 *
 * The app is offline and has no server, so a file leaves through the browser: a download, or the system's
 * own share sheet where the phone has one. Nothing here decides what is in the file.
 */

export interface PickedFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export function saveBytes(bytes: Uint8Array, fileName: string, mimeType: string): void {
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
}

export function canShareFiles(): boolean {
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files: [new File([new Uint8Array([0])], 'probe.bin')] });
  } catch {
    return false;
  }
}

export type ShareOutcome = 'shared' | 'saved' | 'cancelled';

/**
 * Share through the system sheet when the phone has one, and save the file otherwise. A merchant who
 * dismisses the sheet gets 'cancelled', not a silent download he did not ask for.
 */
export async function shareOrSave(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
  title: string,
): Promise<ShareOutcome> {
  if (canShareFiles()) {
    try {
      const file = new File([new Uint8Array(bytes)], fileName, { type: mimeType });
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError') return 'cancelled';
      saveBytes(bytes, fileName, mimeType);
      return 'saved';
    }
  }
  saveBytes(bytes, fileName, mimeType);
  return 'saved';
}

/** Ask the phone for one file. Resolves to null when the merchant closes the picker without choosing. */
export function pickFile(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.position = 'fixed';
    input.style.insetInlineStart = '-9999px';
    let settled = false;
    const finish = (value: PickedFile | null): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(value);
    };
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        finish(null);
        return;
      }
      file
        .arrayBuffer()
        .then((buffer) => finish({ name: file.name, bytes: new Uint8Array(buffer) }))
        .catch(() => finish(null));
    });
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

export function textBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

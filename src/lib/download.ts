/**
 * Handing a file to the phone: one download, from the browser's own object URL.
 *
 * The app is offline and has no server, so a file leaves through the browser. Nothing here decides what is in
 * the file: a report supplies its bytes and its name.
 */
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

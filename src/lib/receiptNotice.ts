/**
 * The one thing the book-wide save notice must never say: that a movement was lost when it was only its photo.
 *
 * The entry sheet sets this when it closes on a movement the device has and a photo it does not. The notice that
 * reads it also asks the receipts key whether that failure is still there, so a retry that lands the photo takes the
 * notice away, and a photo refused on a draft that was never saved never shows it at all.
 */

const listeners = new Set<() => void>();
let reported = false;

export function receiptFailureReported(): boolean {
  return reported;
}

export function subscribeReceiptFailure(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportReceiptFailure(): void {
  if (reported) return;
  reported = true;
  for (const listener of listeners) listener();
}

export function clearReceiptFailure(): void {
  if (!reported) return;
  reported = false;
  for (const listener of listeners) listener();
}

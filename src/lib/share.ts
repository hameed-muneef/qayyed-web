/**
 * A link that opens WhatsApp with the message already written.
 *
 * The app never sends anything by itself: it hands the words to the phone's own WhatsApp, and the merchant
 * decides who receives them. No number is guessed and nothing is addressed here.
 */
export function whatsappLink(text: string): string {
  return 'https://wa.me/?text=' + encodeURIComponent(text);
}

/** Opens WhatsApp pre-addressed to a phone number when digits are present, otherwise lets the user pick a chat. */
export function whatsappPhoneLink(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 7) return whatsappLink(text);
  return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
}

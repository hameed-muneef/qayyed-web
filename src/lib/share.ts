/**
 * A link that opens WhatsApp with the message already written.
 *
 * The app never sends anything by itself: it hands the words to the phone's own WhatsApp, and the merchant
 * decides who receives them. No number is guessed and nothing is addressed here.
 */
export function whatsappLink(text: string): string {
  return 'https://wa.me/?text=' + encodeURIComponent(text);
}

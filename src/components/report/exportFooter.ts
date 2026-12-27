/**
 * The footer of an exported page.
 *
 * It carries the page number and nothing else. The credit line that used to sit here - "exported through the Qayyed app,
 * offline" - is gone from every export surface: a merchant hands these documents to his customers and suppliers, and
 * that line was the part of the page that was ours rather than his. The page number stays because a printed statement
 * that loses a page is a real problem, and the count is the merchant's, not ours.
 */
export function exportPageFooter(page: number, totalPages: number): string {
  return `صفحة ${String(page)} من ${String(totalPages)}`;
}

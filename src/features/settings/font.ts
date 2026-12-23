/**
 * The font-size preference.
 *
 * Every type size in the design tokens is in rem, so the whole app follows the root font size: raising it
 * scales the text and leaves the tap targets and spacing in pixels where they are. That is the one lever this
 * setting needs, and it is why nothing here touches a component's font size directly.
 */

export const FONT_BASE_PX = 16;

export function applyFontScale(scale: number, root: HTMLElement | null = null): void {
  const element = root ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (element === null) return;
  if (scale === 1) {
    element.style.removeProperty('font-size');
    delete element.dataset.fontScale;
    return;
  }
  element.style.fontSize = String(Math.round(FONT_BASE_PX * scale * 100) / 100) + 'px';
  // A layout that must change shape at a larger text size (not only grow) answers this attribute.
  element.dataset.fontScale = String(scale);
}

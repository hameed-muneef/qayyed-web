/**
 * The app's icons, in one place.
 *
 * `lucide-react` is already the app's icon set (docs/DESIGN.md §١٢), so this module does not add a family. It
 * pins the choices that make one family read as one — a single stroke weight, one size scale, outline only, and
 * the same optical alignment inside a container — and it names the metaphor each destination and each row uses,
 * so a screen cannot quietly pick a different one for the same idea.
 *
 * Sizes: the container rules in `src/styles/base.css` (`.qy-btn > svg`, `.qy-notice > svg`, …) already size an
 * icon from the text it sits beside. This module is for the places that have no such container: the bottom bar,
 * a section header, an empty state, a row. Pass one of the scale names, never a raw pixel count.
 */

import type { ComponentType, SVGProps } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  HandCoins,
  House,
  ReceiptText,
  Settings,
  Undo2,
  Wallet,
} from 'lucide-react';
import './icon.css';

export type Glyph = ComponentType<SVGProps<SVGSVGElement> & { readonly size?: number | string }>;

/** The one scale. An icon is drawn at one of these and nothing in between. */
export const ICON_PX = { xs: 14, sm: 16, md: 18, lg: 20, xl: 22 } as const;
export type IconSize = keyof typeof ICON_PX;

/**
 * One weight at every size: the 14px caption icon and the 22px empty-state icon are the same line weight, so
 * a row of icons never looks like two drawings. `icon.css` applies the same value to every lucide icon in the
 * app, including the screens that still pass a size to the library directly.
 */
export const ICON_STROKE = 1.75;

export function Icon({
  glyph: Glyph,
  size = 'md',
  className,
}: {
  readonly glyph: Glyph;
  readonly size?: IconSize;
  readonly className?: string;
}) {
  return (
    <Glyph
      size={ICON_PX[size]}
      strokeWidth={ICON_STROKE}
      className={className === undefined ? 'qy-icon' : 'qy-icon ' + className}
      aria-hidden="true"
      focusable="false"
    />
  );
}

/**
 * The five destinations, each with the metaphor its screen actually is.
 *
 * - home: a house. Where the day's book is.
 * - cashbook (الصندوق): a till receipt. The screen is a list of the day's rows and its closing, not a purse.
 * - budgets: bars. The screen is lines with a limit and a bar against it; a pie chart described a share that
 *   the screen never draws.
 * - debts: a hand taking coins. The screen is people who owe and people who are owed — money moving between
 *   two sides — not a generic address book.
 * - settings: the gear. The one place the familiar symbol is the right one.
 */
export const NAV_ICON = {
  home: House,
  cashbook: ReceiptText,
  budgets: ChartNoAxesColumn,
  debts: HandCoins,
  settings: Settings,
} as const satisfies Record<string, Glyph>;

export type NavIconName = keyof typeof NAV_ICON;

/**
 * One row of the book. The two sides of a debt are the two directions money moves, a payment is money handed
 * over, and a reversal is the undo it is. The same four glyphs are used wherever a row is drawn, so a merchant
 * learns them once.
 */
export const MOVEMENT_ICON = {
  receivable: ArrowDownLeft,
  payable: ArrowUpRight,
  payment: Wallet,
  reversal: Undo2,
} as const satisfies Record<string, Glyph>;

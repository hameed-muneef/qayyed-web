/**
 * Which book the app is showing: «الوضع التجاري» or «الوضع الشخصي».
 *
 * The mode is a parameter the shell hands down, never a value a screen reads for itself (the Compose app does
 * the same: `personal = app.mode() == Mode.PERSONAL`). A screen that shows a book without being told whose it
 * is how the wrong words reach a personal book, so the context has no "unset" state: it starts as the
 * business book, which is the mode a new book starts in.
 */

import { createContext, useContext } from 'react';
import type { Mode } from '../domain/types';

const ModeContext = createContext<Mode>('business');

export const ModeProvider = ModeContext.Provider;

export function useMode(): Mode {
  return useContext(ModeContext);
}

/**
 * On-device personal phrase learning memory for «بوت قيّد».
 *
 * When a user types a phrase in their own dialect that the bot didn't recognize and then taps
 * the intended question chip, Qayyed remembers that mapping locally in localStorage so the user's
 * personal phrasing is understood instantly on every future visit — 100% private & offline.
 */

import { normalizeDialect } from './dialectEngine';

const LEARNED_KEY = 'qy.bot.learned.v1';
const MAX_LEARNED_PHRASES = 150;

export interface LearnedPhraseStore {
  readonly map: Record<string, string>;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLearnedPhrases(storage: StorageLike | null = defaultStorage()): Record<string, string> {
  if (storage === null) return {};
  try {
    const raw = storage.getItem(LEARNED_KEY);
    if (raw === null) return {};
    const parsed = JSON.parse(raw) as { v?: unknown; map?: unknown };
    if (parsed.v !== 1 || typeof parsed.map !== 'object' || parsed.map === null) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.map as Record<string, unknown>)) {
      if (typeof v === 'string' && k.trim() !== '' && v.trim() !== '') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Looks up whether the user has previously taught the bot what this dialect phrase means.
 */
export function lookupLearnedPhrase(
  rawPhrase: string,
  storage: StorageLike | null = defaultStorage(),
): string | null {
  const key = normalizeDialect(rawPhrase);
  if (key.length < 2) return null;
  const map = loadLearnedPhrases(storage);
  return map[key] ?? null;
}

/**
 * Teaches the bot locally that `rawPhrase` maps to `canonicalQuestion`.
 * Returns true if saved, false if invalid/identical.
 */
export function learnPhraseMapping(
  rawPhrase: string,
  canonicalQuestion: string,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  const key = normalizeDialect(rawPhrase);
  const target = canonicalQuestion.trim();
  if (key.length < 2 || target === '' || key === normalizeDialect(target)) return false;

  const map = loadLearnedPhrases(storage);
  map[key] = target;

  // Keep bounded to the most recent MAX_LEARNED_PHRASES entries
  const keys = Object.keys(map);
  const trimmed: Record<string, string> = {};
  for (const k of keys.slice(Math.max(0, keys.length - MAX_LEARNED_PHRASES))) {
    trimmed[k] = map[k]!;
  }

  try {
    storage?.setItem(LEARNED_KEY, JSON.stringify({ v: 1, map: trimmed }));
    return true;
  } catch {
    return false;
  }
}

export function countLearnedPhrases(storage: StorageLike | null = defaultStorage()): number {
  return Object.keys(loadLearnedPhrases(storage)).length;
}

export function clearLearnedPhrases(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(LEARNED_KEY);
  } catch {
    // Ignore storage restriction
  }
}

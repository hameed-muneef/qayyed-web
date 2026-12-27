/**
 * Custom Categories Manager ("إدارة الفئات المخصصة").
 *
 * Lets users create and delete custom Income & Expense categories with a color accent,
 * merged seamlessly with mode default presets across CashEntryModal, Budgets, and Search.
 */

import type { CashKind, Mode } from '../../domain/types';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';
import { normalizeCategoryName } from '../../lib/categoryName';
import { modePresets } from './extras';

export const CATEGORY_COLORS: readonly string[] = [
  '#6D28D9',
  '#1E3A5F',
  '#10B981',
  '#0EA5E9',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#64748B',
];

export interface CustomCategory {
  readonly id: string;
  readonly name: string;
  readonly kind: CashKind;
  readonly color: string;
}

function isCustomCategory(value: unknown): value is CustomCategory {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.name === 'string' &&
    row.name.trim().length > 0 &&
    (row.kind === 'INCOME' || row.kind === 'EXPENSE') &&
    typeof row.color === 'string' &&
    /^#[0-9A-Fa-f]{6}$/.test(row.color)
  );
}

export const customCategoriesStore = defineStore<readonly CustomCategory[]>('qy.cashbook.customCategories', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly CustomCategory[] =>
    Array.isArray(value) && value.every(isCustomCategory),
});

export function addCustomCategory(input: {
  readonly name: string;
  readonly kind: CashKind;
  readonly color: string;
}): { readonly ok: true; readonly value: CustomCategory } | { readonly ok: false; readonly reason: string } {
  const cleanName = input.name.trim().slice(0, 36);
  if (cleanName === '') {
    return { ok: false, reason: 'اكتب اسم الفئة أولاً.' };
  }
  const existing = customCategoriesStore.get();
  if (existing.some((c) => c.kind === input.kind && c.name.trim() === cleanName)) {
    return { ok: false, reason: 'هذه الفئة موجودة بالفعل.' };
  }
  const color = CATEGORY_COLORS.includes(input.color) ? input.color : CATEGORY_COLORS[0]!;
  const created: CustomCategory = {
    id: newId(),
    name: cleanName,
    kind: input.kind,
    color,
  };
  customCategoriesStore.update((current) => [created, ...current]);
  return { ok: true, value: created };
}

export function removeCustomCategory(id: string): void {
  customCategoriesStore.update((current) => current.filter((c) => c.id !== id));
}

export function mergedCategoriesFor(
  mode: Mode,
  kind: CashKind,
  custom: readonly CustomCategory[],
): readonly string[] {
  const out: string[] = [];
  for (const c of custom) {
    if (c.kind === kind && !out.includes(c.name)) out.push(c.name);
  }
  for (const preset of modePresets(mode, kind)) {
    if (!out.includes(preset)) out.push(preset);
  }
  return out;
}

/**
 * Keeps a name the merchant typed as one of his own categories.
 *
 * Called when a row or a budget line is saved with a name the app did not offer, so the list of his categories is the
 * list he actually uses rather than a separate thing he has to maintain. A name that is already a preset, already his,
 * or a near miss of one is not added again: the same category must not appear twice under two spellings, and a near
 * miss is his to confirm, not ours to guess.
 */
export function rememberCategory(name: string, kind: CashKind, mode: Mode = 'business'): CategoryMatch {
  const match = classifyCategory(name, kind, mode);
  if (match.kind !== 'new') return match;
  const created = addCustomCategory({ name, kind, color: CATEGORY_COLORS[0]! });
  return created.ok ? { kind: 'own', name: created.value.name } : match;
}

/** How far apart two spellings are, in single-character edits. */
function editDistance(a: string, b: string): number {
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_unused, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(prev[j]! + 1, current[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = current;
  }
  return prev[cols - 1]!;
}

export type CategoryMatch =
  | { readonly kind: 'preset'; readonly name: string }
  | { readonly kind: 'own'; readonly name: string }
  | { readonly kind: 'near'; readonly name: string }
  | { readonly kind: 'new' };

/**
 * What a typed name is: one the app already offers, one he already made, a near miss of one of those, or new.
 *
 * The near case exists so a second spelling is never added silently, and it is deliberately narrow - a shared prefix
 * is not a near miss, it is another category.
 */
export function classifyCategory(raw: string, kind: CashKind, mode: Mode = 'business'): CategoryMatch {
  const target = normalizeCategoryName(raw);
  if (target === '') return { kind: 'new' };
  const presets = modePresets(mode, kind);
  for (const preset of presets) {
    if (normalizeCategoryName(preset) === target) return { kind: 'preset', name: preset };
  }
  const own = customCategoriesStore.get().filter((row) => row.kind === kind);
  for (const row of own) {
    if (normalizeCategoryName(row.name) === target) return { kind: 'own', name: row.name };
  }
  for (const candidate of [...presets, ...own.map((row) => row.name)]) {
    const normalized = normalizeCategoryName(candidate);
    if (normalized === '') continue;
    // One edit, never two: «وقودد» is a slip of «وقود», while «بقالة» and «بضاعة» are two different categories that
    // happen to be the same length. Merging those would be the app deciding what he meant.
    const distance = editDistance(normalized, target);
    if (distance === 1) return { kind: 'near', name: candidate };
  }
  return { kind: 'new' };
}

export { normalizeCategoryName };

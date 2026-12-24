/**
 * Custom Categories Manager ("إدارة الفئات المخصصة").
 *
 * Lets users create and delete custom Income & Expense categories with a color accent,
 * merged seamlessly with mode default presets across CashEntryModal, Budgets, and Search.
 */

import type { CashKind, Mode } from '../../domain/types';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';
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

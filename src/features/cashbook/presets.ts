/**
 * Quick Presets ("القوالب السريعة المخصّصة") for rapid recurring Cashbook entries.
 *
 * Stored in the active book under `qy.cashbook.presets` using integer Minor amounts.
 * Single tap populates the CashEntryModal draft while leaving the amount adjustable before save.
 */

import { isKnown } from '../../domain/currencies';
import type { CashKind, Mode } from '../../domain/types';
import type { Minor } from '../../domain/money';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';
import { CASH_METHODS, type CashMethod } from './store';

export interface QuickPreset {
  readonly id: string;
  readonly label: string;
  readonly kind: CashKind;
  readonly amountMinor: Minor;
  readonly currency: string;
  readonly category: string;
  readonly method: CashMethod;
  readonly note: string;
}

function isCashMethod(value: unknown): value is CashMethod {
  return typeof value === 'string' && (CASH_METHODS as readonly string[]).includes(value);
}

function isQuickPreset(value: unknown): value is QuickPreset {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.label === 'string' &&
    row.label.trim().length > 0 &&
    (row.kind === 'INCOME' || row.kind === 'EXPENSE') &&
    typeof row.amountMinor === 'number' &&
    Number.isInteger(row.amountMinor) &&
    row.amountMinor >= 0 &&
    typeof row.currency === 'string' &&
    isKnown(row.currency) &&
    typeof row.category === 'string' &&
    isCashMethod(row.method) &&
    typeof row.note === 'string'
  );
}

export const quickPresetsStore = defineStore<readonly QuickPreset[]>('qy.cashbook.presets', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly QuickPreset[] => Array.isArray(value) && value.every(isQuickPreset),
});

export interface CreatePresetInput {
  readonly label: string;
  readonly kind: CashKind;
  readonly amountMinor: Minor;
  readonly currency: string;
  readonly category: string;
  readonly method: CashMethod;
  readonly note?: string;
}

export function addQuickPreset(input: CreatePresetInput): QuickPreset | null {
  const label = input.label.trim();
  if (label === '' || !isKnown(input.currency) || input.amountMinor < 0) return null;
  const preset: QuickPreset = {
    id: newId(),
    label,
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: input.currency,
    category: input.category.trim(),
    method: input.method,
    note: (input.note ?? '').trim(),
  };
  quickPresetsStore.update((current) => [preset, ...current.filter((p) => p.label !== label)].slice(0, 24));
  return preset;
}

export function removeQuickPreset(id: string): void {
  quickPresetsStore.update((current) => current.filter((p) => p.id !== id));
}

/** Suggested starter presets shown when the user hasn't saved any yet (not persisted until tapped or saved). */
export function starterPresets(mode: Mode, currency: string): readonly Omit<QuickPreset, 'id'>[] {
  if (mode === 'personal') {
    return [
      {
        label: 'قهوة',
        kind: 'EXPENSE',
        amountMinor: 0 as Minor,
        currency,
        category: 'طعام وشراب',
        method: 'cash',
        note: 'قهوة',
      },
      {
        label: 'بنزين',
        kind: 'EXPENSE',
        amountMinor: 0 as Minor,
        currency,
        category: 'مواصلات',
        method: 'cash',
        note: 'بنزين',
      },
      {
        label: 'مقاضي بيت',
        kind: 'EXPENSE',
        amountMinor: 0 as Minor,
        currency,
        category: 'مقاضي ومنزل',
        method: 'cash',
        note: 'مقاضي بيت',
      },
      {
        label: 'راتب / دخل',
        kind: 'INCOME',
        amountMinor: 0 as Minor,
        currency,
        category: 'راتب',
        method: 'transfer',
        note: '',
      },
    ];
  }
  return [
    {
      label: 'مبيعات نقدية',
      kind: 'INCOME',
      amountMinor: 0 as Minor,
      currency,
      category: 'مبيعات',
      method: 'cash',
      note: 'مبيعات نقدية',
    },
    {
      label: 'يومية عامل',
      kind: 'EXPENSE',
      amountMinor: 0 as Minor,
      currency,
      category: 'رواتب وأجور',
      method: 'cash',
      note: 'يومية عامل',
    },
    {
      label: 'شراء بضاعة',
      kind: 'EXPENSE',
      amountMinor: 0 as Minor,
      currency,
      category: 'بضاعة ومخزون',
      method: 'cash',
      note: 'شراء بضاعة',
    },
    {
      label: 'إيجار / كهرباء',
      kind: 'EXPENSE',
      amountMinor: 0 as Minor,
      currency,
      category: 'إيجار ومرافق',
      method: 'cash',
      note: '',
    },
  ];
}

/**
 * Global book search: searches parties, cashbook rows, debt entries, and budgets from one bar.
 */

import { formatDisplayIn } from '../../domain/money';
import type { Budget, CashEntry, LedgerEntry, Party } from '../../domain/types';

export interface SearchHitParty {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
}

export interface SearchHitCash {
  readonly id: string;
  readonly category: string;
  readonly note: string | null;
  readonly amountText: string;
  readonly currency: string;
  readonly dateIso: string;
  readonly kind: CashEntry['kind'];
}

export interface SearchHitEntry {
  readonly id: string;
  readonly reference: string;
  readonly partyName: string;
  readonly description: string | null;
  readonly amountText: string;
  readonly currency: string;
  readonly entryDate: string;
}

export interface SearchHitBudget {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly matchedCategory: string | null;
}

export interface GlobalSearchResults {
  readonly parties: readonly SearchHitParty[];
  readonly cash: readonly SearchHitCash[];
  readonly entries: readonly SearchHitEntry[];
  readonly budgets: readonly SearchHitBudget[];
  readonly total: number;
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

export function searchBook(
  rawQuery: string,
  data: {
    readonly parties: readonly Party[];
    readonly cash: readonly CashEntry[];
    readonly entries: readonly LedgerEntry[];
    readonly budgets: readonly Budget[];
  },
  limitPerGroup = 5,
): GlobalSearchResults {
  const needle = norm(rawQuery);
  if (needle === '') {
    return { parties: [], cash: [], entries: [], budgets: [], total: 0 };
  }

  const partyById = new Map<string, Party>();
  for (const party of data.parties) partyById.set(party.id, party);

  const parties: SearchHitParty[] = data.parties
    .filter((party) => party.archivedAt === null)
    .filter(
      (party) =>
        norm(party.name).includes(needle) || (party.phone !== null && norm(party.phone).includes(needle)),
    )
    .slice(0, limitPerGroup)
    .map((party) => ({ id: party.id, name: party.name, phone: party.phone }));

  const cash: SearchHitCash[] = data.cash
    .filter((row) => !row.cancelled)
    .filter((row) => {
      const amount = formatDisplayIn(row.currency, row.amountMinor);
      return (
        norm(row.category).includes(needle) ||
        (row.note !== null && norm(row.note).includes(needle)) ||
        norm(amount).includes(needle)
      );
    })
    .slice(0, limitPerGroup)
    .map((row) => ({
      id: row.id,
      category: row.category,
      note: row.note,
      amountText: formatDisplayIn(row.currency, row.amountMinor),
      currency: row.currency,
      dateIso: row.dateIso,
      kind: row.kind,
    }));

  const reversedIds = new Set<string>();
  for (const entry of data.entries) {
    if (entry.reversesEntryId !== null) reversedIds.add(entry.reversesEntryId);
  }
  const entries: SearchHitEntry[] = data.entries
    .filter((entry) => entry.type !== 'REVERSAL' && !reversedIds.has(entry.id))
    .filter((entry) => {
      const partyName = partyById.get(entry.partyId)?.name ?? '';
      const amount = formatDisplayIn(entry.currency, entry.amountMinor);
      return (
        norm(entry.reference).includes(needle) ||
        norm(partyName).includes(needle) ||
        (entry.description !== null && norm(entry.description).includes(needle)) ||
        norm(amount).includes(needle)
      );
    })
    .slice(0, limitPerGroup)
    .map((entry) => ({
      id: entry.id,
      reference: entry.reference,
      partyName: partyById.get(entry.partyId)?.name ?? '',
      description: entry.description,
      amountText: formatDisplayIn(entry.currency, entry.amountMinor),
      currency: entry.currency,
      entryDate: entry.entryDate,
    }));

  const budgets: SearchHitBudget[] = data.budgets
    .map((budget) => {
      const nameHit = norm(budget.name).includes(needle);
      const lineHit = budget.lines.find((line) => norm(line.category).includes(needle));
      if (!nameHit && lineHit === undefined) return null;
      return {
        id: budget.id,
        name: budget.name,
        currency: budget.currency,
        matchedCategory: lineHit?.category ?? null,
      };
    })
    .filter((item): item is SearchHitBudget => item !== null)
    .slice(0, limitPerGroup);

  const total = parties.length + cash.length + entries.length + budgets.length;
  return { parties, cash, entries, budgets, total };
}

/**
 * The debts write path's rules, pure: no storage, no React, no clock of its own.
 *
 * Every function returns either the value the caller may store or a refusal with a code the screen turns
 * into a line of Arabic (strings.ts). Nothing here rounds, defaults, or guesses: a value that cannot be
 * proven correct is refused.
 *
 * Money rules kept from the Kotlin app: an amount is an integer in its currency's minor unit, more decimals
 * than the currency has is a refusal (never a rounding), zero and negatives are refused, and the ceiling is
 * the same one the ledger was built with.
 */

import { exponentOf, isKnown } from '../../domain/currencies';
import { isIsoDate, isFuture } from '../../lib/dates';
import { parseAmount, type Minor } from '../../domain/money';
import type { EntryType, LedgerEntry, Party, Side } from '../../domain/types';
import type { RefusalCode } from './strings';

export type { RefusalCode };

export type Refusal = { readonly ok: false; readonly code: RefusalCode };
export type Outcome<T> = { readonly ok: true; readonly value: T } | Refusal;

export function refuse(code: RefusalCode): Refusal {
  return { ok: false, code };
}

export function accept<T>(value: T): Outcome<T> {
  return { ok: true, value };
}

/** The largest amount the ledger carries: 10^13 minor units, the same ceiling as the Kotlin app. */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

/** The longest name a party may carry, and the longest phone number. */
export const MAX_NAME_LENGTH = 120;
export const MAX_PHONE_LENGTH = 32;

/**
 * Digits a merchant's keyboard can produce: Arabic-Indic (٠-٩), Persian (۰-۹), the Arabic decimal separator
 * (٫), the Arabic thousands separator (٬) and the Latin ones. Normalised here, once, so the money parser
 * only ever sees what it accepts.
 */
export function normalizeNumberText(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/[\u066c,\u00a0\s]/g, '');
}

/** Parse what the merchant typed into a positive amount of that currency. */
export function parsePositiveAmount(currency: string, text: string): Outcome<Minor> {
  const trimmed = normalizeNumberText(text);
  if (trimmed === '') return refuse('amountEmpty');
  if (!isKnown(currency)) return refuse('currencyUnknown');
  const amount = parseAmount(trimmed, exponentOf(currency));
  if (amount === null) return refuse('amountInvalid');
  if (amount === 0) return refuse('amountZero');
  if (amount > MAX_AMOUNT_MINOR) return refuse('amountTooLarge');
  return accept(amount);
}

/** Control characters and the bidi overrides that let a name read as something else. */
/**
 * Control characters and the bidi overrides that let a name read as something else. Written as code points
 * rather than a regular expression: the ranges are the point, and a reader can see exactly what is refused.
 */
function hasHidden(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const control = code <= 0x1f || code === 0x7f;
    const bidi =
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0xfeff;
    if (control || bidi) return true;
  }
  return false;
}

export function cleanName(raw: string): Outcome<string> {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name === '') return refuse('nameEmpty');
  if (hasHidden(raw)) return refuse('nameHidden');
  if (name.length > MAX_NAME_LENGTH) return refuse('nameTooLong');
  return accept(name);
}

export function cleanPhone(raw: string): Outcome<string> {
  const phone = raw.trim();
  if (phone.length > MAX_PHONE_LENGTH) return refuse('phoneTooLong');
  return accept(phone);
}

/** Two names that a reader would call the same: same letters, same word breaks. */
export function nameKey(name: string): string {
  return name
    .trim()
    .replace(/[\u064b-\u0652\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface PartyInput {
  readonly name: string;
  readonly phone: string;
  readonly isCustomer: boolean;
  readonly isSupplier: boolean;
}

export interface ValidParty {
  readonly name: string;
  readonly phone: string | null;
  readonly isCustomer: boolean;
  readonly isSupplier: boolean;
}

export function validateParty(
  input: PartyInput,
  existing: readonly Party[],
  ignorePartyId: string | null = null,
): Outcome<ValidParty> {
  const name = cleanName(input.name);
  if (!name.ok) return name;
  const phone = cleanPhone(input.phone);
  if (!phone.ok) return phone;
  if (!input.isCustomer && !input.isSupplier) return refuse('roleRequired');

  const key = nameKey(name.value);
  const duplicate = existing.some((party) => party.id !== ignorePartyId && nameKey(party.name) === key);
  if (duplicate) return refuse('nameDuplicate');

  return accept({
    name: name.value,
    phone: phone.value === '' ? null : phone.value,
    isCustomer: input.isCustomer,
    isSupplier: input.isSupplier,
  });
}

export interface EntryInput {
  readonly partyId: string;
  readonly type: Exclude<EntryType, 'REVERSAL'>;
  readonly side: Side;
  readonly currency: string;
  readonly amountText: string;
  readonly entryDate: string;
  readonly dueDate: string;
  readonly description: string;
}

export interface ValidEntry {
  readonly partyId: string;
  readonly type: Exclude<EntryType, 'REVERSAL'>;
  readonly side: Side;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly entryDate: string;
  readonly dueDate: string | null;
  readonly description: string | null;
}

export function validateEntry(
  input: EntryInput,
  parties: readonly Party[],
  today: string,
): Outcome<ValidEntry> {
  const party = parties.find((candidate) => candidate.id === input.partyId);
  if (party === undefined) return refuse('partyMissing');
  if (party.archivedAt !== null) return refuse('partyArchived');
  if (!isKnown(input.currency)) return refuse('currencyUnknown');

  const amount = parsePositiveAmount(input.currency, input.amountText);
  if (!amount.ok) return amount;

  if (!isIsoDate(input.entryDate)) return refuse('dateInvalid');
  if (isFuture(input.entryDate, today)) return refuse('dateFuture');

  const dueRaw = input.dueDate.trim();
  let dueDate: string | null = null;
  if (dueRaw !== '') {
    if (!isIsoDate(dueRaw)) return refuse('dateInvalid');
    if (dueRaw < input.entryDate) return refuse('dueBeforeEntry');
    dueDate = dueRaw;
  }

  const description = input.description.trim();
  return accept({
    partyId: party.id,
    type: input.type,
    side: input.side,
    currency: input.currency,
    amountMinor: amount.value,
    entryDate: input.entryDate,
    dueDate,
    description: description === '' ? null : description,
  });
}

/** `D-000016`: one counter for every entry, so a reference the merchant reads is never reused. */
export function nextReference(counter: number): string {
  const digits = String(counter).padStart(6, '0');
  return 'D-' + digits;
}

/** What a reversal is allowed to cancel. */
export function validateReversal(
  target: LedgerEntry | undefined,
  entries: readonly LedgerEntry[],
): Outcome<LedgerEntry> {
  if (target === undefined) return refuse('entryMissing');
  if (target.type === 'REVERSAL') return refuse('reversalOfReversal');
  const cancelled = entries.some((entry) => entry.type === 'REVERSAL' && entry.reversesEntryId === target.id);
  if (cancelled) return refuse('alreadyReversed');
  return accept(target);
}

export interface AllocationRequest {
  readonly debtEntryId: string;
  readonly amountMinor: Minor;
}

export interface AllocationCheck {
  readonly paymentRemaining: Minor;
  readonly debtRemaining: Minor;
}

/**
 * Allocation caps, checked against what is still live: the payment cannot cover more than it still has,
 * the debt cannot receive more than it still owes, and the two must sit on the same account.
 */
export function checkAllocations(
  payment: LedgerEntry,
  debts: readonly LedgerEntry[],
  requested: readonly AllocationRequest[],
  remainingByDebt: (debtId: string) => Minor,
  paymentRemaining: Minor,
): Outcome<readonly AllocationRequest[]> {
  if (payment.type !== 'PAYMENT') return refuse('allocationWrongAccount');
  let total = 0;
  const allocatedByDebt = new Map<string, number>();
  const kept: AllocationRequest[] = [];
  for (const row of requested) {
    if (row.amountMinor < 0) return refuse('allocationNegative');
    if (row.amountMinor === 0) continue;
    const debt = debts.find((entry) => entry.id === row.debtEntryId);
    if (debt === undefined || debt.type !== 'DEBT') return refuse('allocationMissing');
    if (
      debt.partyId !== payment.partyId ||
      debt.side !== payment.side ||
      debt.currency !== payment.currency
    ) {
      return refuse('allocationWrongAccount');
    }
    const nextForDebt = (allocatedByDebt.get(debt.id) ?? 0) + row.amountMinor;
    if (nextForDebt > remainingByDebt(debt.id)) return refuse('allocationExceedsDebt');
    allocatedByDebt.set(debt.id, nextForDebt);
    total += row.amountMinor;
    if (total > paymentRemaining) return refuse('allocationExceedsPayment');
    kept.push({ debtEntryId: row.debtEntryId, amountMinor: row.amountMinor });
  }
  if (kept.length === 0) return refuse('allocationNothing');
  return accept(kept);
}

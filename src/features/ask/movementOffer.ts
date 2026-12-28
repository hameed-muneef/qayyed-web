import { formatDisplayIn, parseAmountIn } from '../../domain/money';
import { currencyName } from '../debts/format';
import type { ParsedVoiceEntry } from '../../lib/voiceEntry';

/**
 * A movement the ask screen understood, offered for review and never written here.
 *
 * The ask screen answers questions. When a sentence is a movement instead, the honest answer is one line saying what
 * was understood, plus a way to open the sheet that already knows how to review and save it. Nothing is stored by this
 * module: it only describes, and the button hands the parsed entry to the voice dock.
 */
export interface MovementOffer {
  /** What the sentence is, in one line, in the merchant's words. */
  readonly line: string;
  /** The person the sentence named that the book does not hold, or null when there is none. */
  readonly unknownParty: string | null;
}

function amountLabel(parsed: ParsedVoiceEntry, bookCurrency: string | null): string | null {
  if (parsed.amountText === null) return null;
  const currency = parsed.currency ?? bookCurrency ?? '';
  if (currency === '') return parsed.amountText;
  const amount = parseAmountIn(currency, parsed.amountText);
  if (amount === null) return parsed.amountText + ' ' + currencyName(currency);
  return formatDisplayIn(currency, amount) + ' ' + currencyName(currency);
}

/**
 * One line saying what the sentence is, or null when it is not a movement the sheet could take.
 *
 * A sentence with no kind, or with no figure, is not offered: the sheet needs a figure, and offering one without it
 * would be the app guessing what the merchant meant.
 */
export function movementOfferFor(
  parsed: ParsedVoiceEntry,
  input: { readonly bookCurrency: string | null; readonly knownParties: readonly string[] },
): MovementOffer | null {
  // A movement whose direction the sentence does not decide («دفعت ٥٠٠ لسالم»: spent at his shop, or a settlement of what
  // the merchant owes him) is still a movement: the offer opens the sheet with what was heard and lets him choose, rather
  // than the chat answering with somebody's balance.
  if (parsed.kind === null && parsed.amountText !== null && parsed.partyName !== null && !parsed.isQuestion) {
    const undecidedMoney = amountLabel(parsed, input.bookCurrency);
    if (undecidedMoney === null) return null;
    const undecidedParty = parsed.partyName.trim();
    return {
      line: 'حركة على «' + undecidedParty + '» — ' + undecidedMoney + ' · اختر نوعها في الخانة',
      unknownParty: input.knownParties.some(
        (name) =>
          name.trim() === undecidedParty || name.includes(undecidedParty) || undecidedParty.includes(name),
      )
        ? null
        : undecidedParty,
    };
  }
  if (parsed.kind === null || parsed.amountText === null) return null;
  const money = amountLabel(parsed, input.bookCurrency);
  if (money === null) return null;
  const party = parsed.partyName === null ? '' : parsed.partyName.trim();
  const known =
    party !== '' &&
    input.knownParties.some((name) => name.trim() === party || name.includes(party) || party.includes(name));

  let line: string;
  if (parsed.kind === 'DEBT') {
    line =
      parsed.debtSide === 'PAYABLE' ? `دين عليك لـ«${party}» — ${money}` : `دين لك على «${party}» — ${money}`;
    if (party === '') line = parsed.debtSide === 'PAYABLE' ? `دين عليك — ${money}` : `دين لك — ${money}`;
  } else if (parsed.kind === 'PAYMENT') {
    line = party === '' ? `دفعة — ${money}` : `دفعة لـ«${party}» — ${money}`;
  } else if (parsed.kind === 'EXPENSE') {
    line = parsed.category === null ? `مصروف — ${money}` : `مصروف — ${money} · ${parsed.category}`;
  } else {
    // Income names where the money came from when the sentence said so: «وصل حوالة ٥٠ ألف من أحمد» is 50,000 in from
    // أحمد, and a row that cannot say that is not traceable. The name rides on the entry; no balance moves, because
    // nothing in the sentence says he owed it.
    const from = party === '' ? '' : ` · من «${party}»`;
    line = parsed.category === null ? `دخل — ${money}${from}` : `دخل — ${money} · ${parsed.category}${from}`;
  }

  if (party !== '' && !known) {
    line += ` · «${party}» ليس في الدفتر — ستفتح الخانة لإضافته`;
  }
  if (parsed.currency !== null && input.bookCurrency !== null && parsed.currency !== input.bookCurrency) {
    line += ` · عملة غير عملة الدفتر (${parsed.currency}) ولن أحوّلها`;
  }
  return { line, unknownParty: party !== '' && !known ? party : null };
}

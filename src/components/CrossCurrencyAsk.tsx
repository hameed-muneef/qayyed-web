import type { CrossCurrencyNotice } from '../lib/crossCurrency';

interface Props {
  readonly notice: CrossCurrencyNotice;
  /** Saves with the warning read, exactly as the merchant confirmed it. */
  readonly onConfirm: () => void;
  /** Leaves the entry unsaved and the sheet as it was. */
  readonly onCancel: () => void;
}

/**
 * One line, then a confirm and a cancel, before an entry lands in a currency the party's balance is not kept in.
 *
 * Nothing is converted and nothing is joined: the sentence names the balance that stays and the balance this entry opens,
 * so the merchant chooses with both figures in front of him. It is the same block wherever an entry is saved, so the
 * sentence a merchant reads on the debts screen is the one he reads in the cash sheet.
 */
export function CrossCurrencyAsk({ notice, onConfirm, onCancel }: Props): React.ReactElement {
  return (
    <div className="qy-notice" role="alert" data-testid="cross-currency-ask">
      <p data-testid="cross-currency-line" style={{ margin: 0 }}>
        {notice.line}
      </p>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button
          type="button"
          className="qy-btn qy-btn--primary qy-btn--sm"
          data-testid="cross-currency-confirm"
          onClick={onConfirm}
        >
          تأكيد
        </button>
        <button
          type="button"
          className="qy-btn qy-btn--tonal qy-btn--sm"
          data-testid="cross-currency-cancel"
          onClick={onCancel}
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

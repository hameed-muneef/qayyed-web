/**
 * What a screen shows when the book on this device cannot be read.
 *
 * A merchant must never have to tell "nothing has happened yet" from "your book could not be read". So a screen
 * that would print a money figure prints this instead: it names what could not be read, says plainly what he can
 * do about it, and offers the two things he can actually do from here — try again, or go to the backup screen.
 * No figure is drawn beside it, because a zero built on a book that was not read is a claim, not a fact.
 *
 * The write side lives with each feature: a store whose readState() is 'unreadable' refuses to be written over,
 * and the screens keep their save controls away from it. This component is only the visible half.
 */
import { useRouter } from '../app/router';
import './unreadableBook.css';

export interface UnreadableBookProps {
  /** What could not be read, in his words: «دفتر الصندوق», «دفتر الديون», «دفتر الميزانيات». */
  readonly what: string;
  /** The test id the journeys read. Each screen keeps its own, so a journey names the screen it is on. */
  readonly testId?: string;
}

export function UnreadableBook({ what, testId = 'unreadable-book' }: UnreadableBookProps) {
  const { navigate } = useRouter();
  return (
    <section className="qy-unreadable" role="alert" data-testid={testId}>
      <h2 className="qy-unreadable__title">تعذّرت قراءة {what}</h2>
      <p className="qy-unreadable__text">
        الملف موجود على الجهاز لكن محتواه غير مقروء، فلا نعرض أرقامًا ولا نكتب فوقه: أي رقم هنا سيكون تخمينًا،
        وأي حفظ فوقه قد يضيّع سجلاتك.
      </p>
      <p className="qy-unreadable__text">تستطيع استعادة نسخة احتياطية، أو إعادة المحاولة مرة أخرى.</p>
      <div className="qy-unreadable__actions">
        <button
          type="button"
          className="qy-btn qy-btn--primary"
          data-testid="unreadable-retry"
          onClick={() => window.location.reload()}
        >
          إعادة المحاولة
        </button>
        <button
          type="button"
          className="qy-btn qy-btn--tonal"
          data-testid="unreadable-backup"
          onClick={() => navigate('/settings/backup')}
        >
          استعادة من نسخة احتياطية
        </button>
      </div>
    </section>
  );
}

/**
 * What the app shows when the device's own database will not open.
 *
 * In that state the whole session runs in memory: every screen would look normal, every save would look saved, and all
 * of it would be gone at the next launch. A warning at the top is not enough for that, because a merchant typing into a
 * sheet is looking at the sheet. So the app does not open at all: one screen says what happened, that nothing on the
 * device was deleted, and how to try again.
 */
import './storageBlocked.css';

export function StorageBlocked({ detail }: { readonly detail: string | null }) {
  return (
    <main className="qy-blocked" role="alert" data-testid="storage-blocked">
      <h1 className="qy-blocked__title">تعذّر فتح دفترك على هذا الجهاز</h1>
      <p className="qy-blocked__text">
        ما فتحت قاعدة البيانات التي يحفظ فيها التطبيق حركاتك، فما راح أسمح بالكتابة: أي حركة تكتبها الآن تبقى
        في الشاشة وتضيع أول ما تقفل التطبيق.
      </p>
      <p className="qy-blocked__text qy-blocked__text--calm">
        بياناتك القديمة ما انحذفت — الملف موجود على الجهاز، والمشكلة في فتحه فقط.
      </p>
      <button type="button" className="qy-blocked__retry" onClick={() => window.location.reload()}>
        إعادة المحاولة
      </button>
      {detail === null ? null : (
        <p className="qy-blocked__detail" dir="ltr" data-testid="storage-blocked-detail">
          {detail}
        </p>
      )}
    </main>
  );
}

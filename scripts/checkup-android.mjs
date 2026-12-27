/* eslint-disable no-undef -- a Node script driven by the emulator runner, not app code. */
/**
 * Drives the packaged Android app through the WebView's own DevTools protocol.
 *
 * Read-only checkup tooling: it seeds a synthetic ledger, records one cash row through the UI, reads the figure back,
 * and prints what it saw. Run twice by scripts/checkup-android.sh - once before a force-stop, once after a relaunch -
 * so the second run answers "did the book survive the process being killed".
 */
const ENDPOINT = 'http://127.0.0.1:9222';
const MODE = process.argv[2] ?? 'seed';

function log(kind, value) {
  console.log('CHECKUP ' + kind + ' ' + JSON.stringify(value));
}

async function findPage() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const res = await fetch(ENDPOINT + '/json/list');
      const list = await res.json();
      const page = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl !== undefined);
      if (page !== undefined) return page;
    } catch {
      /* the forward is not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return null;
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (waiter !== undefined) {
      pending.delete(message.id);
      waiter(message);
    }
  });
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, (message) => {
        if (message.error !== undefined) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      });
      socket.send(JSON.stringify({ id, method, params: params ?? {} }));
    });
  return { send, close: () => socket.close() };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails !== undefined) {
    throw new Error(
      result.exceptionDetails.text + ' ' + JSON.stringify(result.exceptionDetails.exception ?? {}),
    );
  }
  return result.result.value;
}

const SEED = `
(() => {
  const put = (key, data) => localStorage.setItem(key, JSON.stringify({ v: 1, data }));
  put('qy.settings.business', { name: 'بقانة البركة', country: 'YE', createdAt: 1, defaultCurrency: 'YER', fxBase: '', registry: '5512' });
  put('qy.debts.parties', [{ id: 'p1', name: 'أحمد', phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 }]);
  put('qy.debts.entries', [
    { id: 'd1', reference: 'D-000001', type: 'DEBT', partyId: 'p1', side: 'RECEIVABLE', currency: 'YER', amountMinor: 2000000, entryDate: '2026-12-20', dueDate: null, description: null, createdAt: 1, reversesEntryId: null, correctionOfId: null, actor: 'user', purpose: '' },
    { id: 'd2', reference: 'D-000002', type: 'PAYMENT', partyId: 'p1', side: 'RECEIVABLE', currency: 'YER', amountMinor: 800000, entryDate: '2026-12-21', dueDate: null, description: null, createdAt: 1, reversesEntryId: null, correctionOfId: null, actor: 'user', purpose: '' },
  ]);
  put('qy.debts.allocations', []);
  put('qy.debts.counters', { entry: 2 });
  put('qy.cashbook.entries', [
    { id: 'c1', kind: 'EXPENSE', category: 'بضاعة ومخزون', currency: 'YER', amountMinor: 450000, dateIso: '2026-12-24', note: null, party: null, cancelled: false, cancelledAt: null, method: 'cash' },
    { id: 'c2', kind: 'INCOME', category: 'مبيعات', currency: 'YER', amountMinor: 900000, dateIso: '2026-12-25', note: null, party: null, cancelled: false, cancelledAt: null, method: 'cash' },
  ]);
  return true;
})()
`;

const READ = `
(() => {
  const raw = localStorage.getItem('qy.cashbook.entries');
  let rows = null;
  try { rows = JSON.parse(raw).data.length; } catch { rows = 'unreadable'; }
  const hero = document.querySelector('[data-testid="dashboard-hero-balance"]');
  const card = document.querySelector('[data-testid="stat-card-cashbook"] .qy-dash__stat-val');
  const word = document.querySelector('[data-testid="stat-card-cashbook-word"]');
  return {
    hash: location.hash,
    rows,
    hero: hero === null ? null : hero.textContent.trim(),
    card: card === null ? null : card.textContent.trim(),
    word: word === null ? null : word.textContent.trim(),
    body: (document.body.innerText || '').slice(0, 400),
  };
})()
`;

const ADD = `
(() => {
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const button = document.querySelector('[data-testid="quick-btn-expense"]');
  if (button === null) return { error: 'no quick-btn-expense' };
  button.click();
  return { opened: true };
})()
`;

const SENTENCE = `
(() => {
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const input = document.querySelector('[data-testid="cash-sentence-input"]');
  if (input === null) return { present: false };
  setValue(input, 'صرفت 500 بنزين');
  const apply = document.querySelector('[data-testid="cash-sentence-apply"]');
  if (apply === null) return { present: true, apply: false };
  apply.click();
  return { present: true, apply: true };
})()
`;

const SENTENCE_READ = `
(() => {
  const amount = document.querySelector('[data-testid="cashbook-amount"]');
  const category = document.querySelector('[data-testid="cashbook-category"]');
  return { amount: amount === null ? null : amount.value, category: category === null ? null : category.value };
})()
`;

const SAVE = `
(() => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const save = buttons.find((b) => (b.textContent || '').includes('حفظ'));
  if (save === undefined) return { error: 'no save button' };
  save.click();
  return { clicked: (save.textContent || '').trim() };
})()
`;

const OCR = `
(() => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const scan = buttons.find((b) => (b.getAttribute('data-testid') || '') === 'cashbook-ocr-scan');
  if (scan === undefined) return { error: 'no scan button in the DOM' };
  const rect = scan.getBoundingClientRect();
  return { present: true, visible: rect.width > 0 && rect.height > 0, disabled: scan.disabled === true };
})()
`;

async function main() {
  const page = await findPage();
  if (page === null) {
    log('error', { stage: 'devtools', detail: 'no debuggable page after 30s' });
    process.exit(2);
  }
  log('page', { url: page.url, title: page.title });
  const cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');

  if (MODE === 'seed') {
    await evaluate(cdp, SEED);
    await evaluate(cdp, 'location.hash = "#/"; location.reload(); true');
    await new Promise((resolve) => setTimeout(resolve, 4000));
    log('seeded', await evaluate(cdp, READ));

    log('open', await evaluate(cdp, ADD));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    // The typed field: one sentence in, the sheet's own fields out. Nothing is saved until the save button is pressed.
    log('typedSentence', await evaluate(cdp, SENTENCE));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    log('typedFilled', await evaluate(cdp, SENTENCE_READ));
    log('save', await evaluate(cdp, SAVE));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    log('afterSave', await evaluate(cdp, READ));

    log('ocr', await evaluate(cdp, OCR));
  } else {
    log('relaunched', await evaluate(cdp, READ));
  }
  cdp.close();
}

main().catch((error) => {
  log('error', { stage: 'script', detail: String(error).slice(0, 400) });
  process.exit(1);
});

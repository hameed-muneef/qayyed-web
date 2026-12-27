/* eslint-disable no-undef -- a Node script driven by the emulator runner, not app code. */
/**
 * Drives the packaged Android app through the WebView's own DevTools protocol.
 *
 * Read-only checkup tooling: it completes the first run, records one cash row through the sheet, reads the figure back,
 * and prints what it saw. Run twice by scripts/checkup-android.sh - once before a force-stop, once after a relaunch -
 * so the second run answers "did the book survive the process being killed".
 *
 * The first run is driven through its own screen, not by writing storage: on the phone the book lives in SQLite
 * (src/lib/sqlite), so a localStorage seed would be invisible to the app and would prove nothing.
 */
const ENDPOINT = 'http://127.0.0.1:9222';
const MODE = process.argv[2] ?? 'seed';

const BOOK_NAME = 'بقانة البركة';
const BOOK_COUNTRY = 'YE';
const BOOK_CURRENCY = 'YER';

function log(kind, value) {
  console.log('CHECKUP ' + kind + ' ' + JSON.stringify(value));
}

async function findPage() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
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

/**
 * Polls one expression until it answers something truthy, or the time runs out.
 *
 * A reload destroys the execution context mid-poll, so a throw is "not yet", not a failure: the whole point of this
 * helper is to wait for a screen the app draws after its own storage has been opened.
 */
async function waitFor(cdp, expression, timeoutMs, stepMs = 800) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evaluate(cdp, expression);
    } catch {
      last = null;
    }
    if (last !== null && last !== false && last !== '' && last !== undefined) return last;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return last;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SCREEN = `
(() => {
  if (document.querySelector('[data-testid="quick-btn-expense"]') !== null) return 'home';
  if (document.querySelector('[data-testid="onboarding-screen"]') !== null) return 'onboarding';
  if (document.querySelector('[data-testid="lock-gate"]') !== null) return 'locked';
  return null;
})()
`;

const READ = `
(() => {
  const pick = (sel) => {
    const el = document.querySelector(sel);
    return el === null ? null : el.textContent.trim();
  };
  return {
    hash: location.hash,
    hero: pick('[data-testid="dashboard-hero-balance"]'),
    card: pick('[data-testid="stat-card-cashbook"] .qy-dash__stat-val'),
    word: pick('[data-testid="stat-card-cashbook-word"]'),
    toast: pick('.qy-global-toast'),
    body: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300),
  };
})()
`;

const PICK_MODE = `
(() => {
  const mode = document.querySelector('[data-testid="onboarding-mode-business"]');
  if (mode === null) return { error: 'no mode button' };
  mode.click();
  return { clicked: true };
})()
`;

const FILL_IDENTITY = `
(() => {
  const setValue = (el, value) => {
    const proto =
      el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  };
  const name = document.querySelector('[data-testid="onboarding-name"]');
  const country = document.querySelector('[data-testid="onboarding-country"]');
  const currency = document.querySelector('[data-testid="onboarding-currency"]');
  if (name === null || country === null || currency === null) {
    return { error: 'identity fields missing' };
  }
  setValue(name, ${JSON.stringify(BOOK_NAME)});
  setValue(country, ${JSON.stringify(BOOK_COUNTRY)});
  setValue(currency, ${JSON.stringify(BOOK_CURRENCY)});
  return { filled: true };
})()
`;

const SUBMIT_IDENTITY = `
(() => {
  const submit = document.querySelector('[data-testid="onboarding-submit"]');
  if (submit === null) return { error: 'no submit button' };
  if (submit.disabled) return { error: 'submit still disabled after filling the fields' };
  submit.click();
  return { clicked: true };
})()
`;

const OPEN_SHEET = `
(() => {
  const button = document.querySelector('[data-testid="quick-btn-expense"]');
  if (button === null) return { error: 'no quick-btn-expense' };
  button.click();
  return { opened: true };
})()
`;

const SHEET_READY = `
document.querySelector('[data-testid="cashbook-save"]') !== null
`;

const SENTENCE_FIELD = `
document.querySelector('[data-testid="cash-sentence-input"]') !== null
`;

const FILL_ROW = `
(() => {
  const setValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const amount = document.querySelector('[data-testid="cashbook-amount"]');
  if (amount === null) return { error: 'no amount field' };
  setValue(amount, '500');
  // The category is a text input with a datalist, and the chips beside it set the same field: the first chip is the
  // app's own suggestion, so the row uses a category the book already knows.
  const chip = document.querySelector('.qy-chips .qy-chip');
  let category = null;
  if (chip !== null) {
    chip.click();
    category = (chip.textContent || '').trim();
  }
  return { amount: '500', category };
})()
`;

const SENTENCE_READ = `
(() => {
  const amount = document.querySelector('[data-testid="cashbook-amount"]');
  const category = document.querySelector('[data-testid="cashbook-category"]');
  return {
    amount: amount === null ? null : amount.value,
    category: category === null ? null : category.value,
  };
})()
`;

const SAVE = `
(() => {
  const save = document.querySelector('[data-testid="cashbook-save"]');
  if (save === null) return { error: 'no save button' };
  save.click();
  return { clicked: true };
})()
`;

const OCR = `
(() => {
  const scan = document.querySelector('[data-testid="cashbook-ocr-scan"]');
  if (scan === null) return { present: false };
  const rect = scan.getBoundingClientRect();
  return { present: true, visible: rect.width > 0 && rect.height > 0, disabled: scan.disabled === true };
})()
`;

/** The first run, exactly as a person does it: kind of book, then the three fields, then the book opens. */
async function firstRun(cdp) {
  log('mode', await evaluate(cdp, PICK_MODE));
  await sleep(900);
  log('identity', await evaluate(cdp, FILL_IDENTITY));
  await sleep(900);
  log('submit', await evaluate(cdp, SUBMIT_IDENTITY));
  const screen = await waitFor(cdp, SCREEN, 40000);
  log('afterFirstRun', { screen, read: await evaluate(cdp, READ) });
  return screen === 'home';
}

async function main() {
  const page = await findPage();
  if (page === null) {
    log('error', { stage: 'devtools', detail: 'no debuggable page after 60s' });
    process.exit(2);
  }
  log('page', { url: page.url, title: page.title });
  const cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');

  const screen = await waitFor(cdp, SCREEN, 60000);
  log('screen', { screen });

  if (MODE === 'seed') {
    if (screen === 'onboarding') {
      const opened = await firstRun(cdp);
      if (!opened) {
        log('error', { stage: 'firstRun', detail: 'the book never opened; nothing else could be checked' });
        cdp.close();
        process.exit(3);
      }
    }

    log('open', await evaluate(cdp, OPEN_SHEET));
    const sheet = await waitFor(cdp, SHEET_READY, 15000);
    if (sheet !== true) {
      log('error', { stage: 'sheet', detail: 'the cash sheet never appeared' });
      cdp.close();
      process.exit(4);
    }

    // Which sheet did the quick-add button open, and does it carry the typed-sentence field?
    log('sentenceField', { present: (await waitFor(cdp, SENTENCE_FIELD, 4000, 500)) === true });

    // One row in, through the sheet's own fields. Nothing is saved until the save button is pressed.
    log('fill', await evaluate(cdp, FILL_ROW));
    await sleep(1200);
    log('filled', await evaluate(cdp, SENTENCE_READ));

    log('save', await evaluate(cdp, SAVE));
    await sleep(3500);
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

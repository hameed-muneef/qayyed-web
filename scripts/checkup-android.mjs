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
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createLegs } from './checkup-legs.mjs';

/** The device's own numbers: what density and font scale the WebView is laying out under. */
function deviceInfo() {
  const read = (args) => {
    try {
      return execFileSync('adb', args, { encoding: 'utf8', timeout: 15000 }).trim();
    } catch {
      return null;
    }
  };
  return {
    size: read(['shell', 'wm', 'size']),
    density: read(['shell', 'wm', 'density']),
    fontScale: read(['shell', 'settings', 'get', 'system', 'font_scale']),
  };
}

/** The packaged app's id, from android/app/build.gradle. */
const PACKAGE = 'app.qayyid.web';

const ENDPOINT = 'http://127.0.0.1:9222';
const MODE = process.argv[2] ?? 'seed';

const BOOK_NAME = 'بقانة البركة';
const BOOK_COUNTRY = 'YE';
const BOOK_CURRENCY = 'YER';

function log(kind, value) {
  console.log('CHECKUP ' + kind + ' ' + JSON.stringify(value));
}

/**
 * The file the app just handed to the system chooser, read off the device through adb.
 *
 * The share path on a phone writes the PDF into the app's cache and passes the chooser its URI, so the question "did a
 * real PDF leave the app" is answered by the cache directory itself: the newest file in cache/shared, its byte size, and
 * its first bytes. The debug build is run-as-able, which is what makes this readable at all.
 */
/**
 * The names in Download/qayyed, where a saved document actually lands.
 *
 * The complaint was about names, and the share copy is only half of it: this reads the folder the merchant opens in his
 * file manager, so the saved name is a fact off the phone and not a reading of the code.
 */
function deviceSavedNames() {
  try {
    const listing = execFileSync('adb', ['shell', 'ls', '-t', '/sdcard/Download/qayyed'], {
      encoding: 'utf8',
      timeout: 20000,
    }).trim();
    const names = listing
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    const newest = names[0] ?? null;
    let bytes = null;
    let head = null;
    if (newest !== null) {
      try {
        bytes = Number(
          execFileSync('adb', ['shell', 'stat', '-c', '%s', '/sdcard/Download/qayyed/' + newest], {
            encoding: 'utf8',
            timeout: 15000,
          }).trim(),
        );
        head = execFileSync('adb', ['shell', 'head', '-c', '5', '/sdcard/Download/qayyed/' + newest], {
          encoding: 'utf8',
          timeout: 15000,
        }).trim();
      } catch {
        /* the listing is still the answer that matters */
      }
    }
    return { names, newest, bytes, head };
  } catch (error) {
    return { names: [], newest: null, error: String(error).slice(0, 200) };
  }
}

function deviceShared() {
  try {
    const listing = execFileSync('adb', ['shell', 'run-as', PACKAGE, 'ls', '-t', 'cache/shared'], {
      encoding: 'utf8',
      timeout: 20000,
    })
      .trim()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    const newest = listing[0] ?? null;
    if (newest === null) return { files: [], newest: null };
    const path = 'cache/shared/' + newest;
    const size = execFileSync('adb', ['shell', 'run-as', PACKAGE, 'stat', '-c', '%s', path], {
      encoding: 'utf8',
      timeout: 20000,
    }).trim();
    const head = execFileSync('adb', ['shell', 'run-as', PACKAGE, 'head', '-c', '5', path], {
      encoding: 'utf8',
      timeout: 20000,
    }).trim();
    const bytes = Number.parseInt(size, 10);
    return { files: listing.slice(0, 5), newest, bytes: Number.isFinite(bytes) ? bytes : null, head };
  } catch (error) {
    return { files: [], newest: null, error: String(error).slice(0, 200) };
  }
}

/**
 * The automatic backup files, read off the device.
 *
 * They live in the app's own Documents folder, which on Android is files/auto. The first five bytes are the container's
 * magic, so this answers both questions at once: a file appeared, and it is a .qyb rather than an empty or truncated one.
 */
function deviceAuto() {
  // @capacitor/filesystem maps Directory.Documents to the PUBLIC Documents folder, and Directory.Data to the app's own
  // files dir. Both are checked rather than assumed, and the answer says which one held the file.
  const candidates = [
    { where: 'files/auto', adb: false },
    { where: '/storage/emulated/0/Documents/auto', adb: true },
  ];
  for (const candidate of candidates) {
    try {
      const listArgs = candidate.adb
        ? ['shell', 'ls', '-t', candidate.where]
        : ['shell', 'run-as', PACKAGE, 'ls', '-t', candidate.where];
      const listing = execFileSync('adb', listArgs, { encoding: 'utf8', timeout: 20000 })
        .trim()
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('ls:'));
      const newest = listing[0] ?? null;
      if (newest === null) continue;
      const path = candidate.where + '/' + newest;
      const statArgs = candidate.adb
        ? ['shell', 'stat', '-c', '%s', path]
        : ['shell', 'run-as', PACKAGE, 'stat', '-c', '%s', path];
      const headArgs = candidate.adb
        ? ['shell', 'head', '-c', '5', path]
        : ['shell', 'run-as', PACKAGE, 'head', '-c', '5', path];
      const size = execFileSync('adb', statArgs, { encoding: 'utf8', timeout: 20000 }).trim();
      const head = execFileSync('adb', headArgs, { encoding: 'utf8', timeout: 20000 }).trim();
      const bytes = Number.parseInt(size, 10);
      return {
        where: candidate.where,
        files: listing.slice(0, 6),
        newest,
        bytes: Number.isFinite(bytes) ? bytes : null,
        head,
      };
    } catch {
      /* try the next place */
    }
  }
  return { where: null, files: [], newest: null, error: 'no auto backup folder found on the device' };
}

/** Close whatever system dialog is on top, so the next leg looks at the app and not at a chooser. */
function dismissSystemDialog() {
  try {
    execFileSync('adb', ['shell', 'input', 'keyevent', 'KEYCODE_BACK'], { encoding: 'utf8', timeout: 20000 });
    return true;
  } catch {
    return false;
  }
}

/** A screenshot of the WebView itself, written into the artifact folder: the card as the merchant sees it. */
async function screenshot(cdp, name) {
  try {
    try {
      await cdp.send('Page.enable');
    } catch {
      /* not every WebView needs it */
    }
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const data = result?.data ?? null;
    if (typeof data !== 'string') return null;
    const out = process.env.CHECKUP_OUT ?? 'checkup-out';
    await mkdir(out, { recursive: true });
    await writeFile(out + '/' + name, Buffer.from(data, 'base64'));
    return name;
  } catch {
    return null;
  }
}

/** What the screen shows in front of the merchant: a chooser means the intent left the app. */
function focusedWindow() {
  try {
    const dump = execFileSync('adb', ['shell', 'dumpsys', 'window', 'windows'], {
      encoding: 'utf8',
      timeout: 20000,
    });
    const line = dump.split('\n').find((row) => row.includes('mCurrentFocus')) ?? '';
    return line.trim().slice(0, 200);
  } catch (error) {
    return String(error).slice(0, 200);
  }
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
  // What the page itself reported: an exception or a console error is the difference between a screen that is slow and
  // a screen that never rendered, and a blank WebView prints neither on its own.
  const events = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails ?? {};
      events.push({
        kind: 'exception',
        text: String(details.text ?? ''),
        detail: String(details.exception?.description ?? details.exception?.value ?? '').slice(0, 400),
      });
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      events.push({
        kind: 'console-error',
        text: (message.params.args ?? [])
          .map((arg) => String(arg.value ?? arg.description ?? ''))
          .join(' ')
          .slice(0, 400),
      });
    }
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
  return { send, close: () => socket.close(), events };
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

/**
 * The microphone with the network off, driven from the home screen.
 *
 * The complaint was about what a person sees: press the mic, and the panel says «جارٍ الاستماع…» and never stops saying
 * it. So this presses the dock's mic button, samples the voice bar every half second for fifteen seconds, and reports the
 * sequence: whether the bar left the listening state by itself, and which sentence it left with.
 */
const MIC_PRESS = `(async () => {
  location.hash = '#/';
  await new Promise((r) => setTimeout(r, 1200));
  const mic = document.querySelector('[data-testid="quick-btn-voice"]');
  if (mic === null) return { error: 'no mic button on the home screen' };
  mic.click();
  const started = Date.now();
  const seen = [];
  let last = '';
  while (Date.now() - started < 15000) {
    const bar = document.querySelector('[data-testid="voice-entry-status"]');
    const text = bar === null ? '' : bar.textContent.replace(/\\s+/g, ' ').trim();
    if (text !== last) {
      seen.push({ ms: Date.now() - started, text });
      last = text;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  const bar = document.querySelector('[data-testid="voice-entry-status"]');
  const final = bar === null ? '' : bar.textContent.replace(/\\s+/g, ' ').trim();
  const stillListening = final.includes('جارٍ الاستماع');
  const close = bar === null ? null : bar.querySelector('.qy-voice-close');
  if (close !== null) close.click();
  await new Promise((r) => setTimeout(r, 800));
  const gone = document.querySelector('[data-testid="voice-entry-status"]') === null;
  return { seen, final, stillListening, closed: gone };
})()`;

/**
 * The help section and the bridge to it, driven on the phone.
 *
 * Opens settings, presses «مساعدة», counts the topics, searches one, then goes to the ask screen, types a how-to
 * question, and checks that the bridge appeared and that its button lands in the help section.
 */
const HELP_DRIVE = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el === null ? '' : el.textContent.replace(/\\s+/g, ' ').trim());
  const setValue = (el, value) => {
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  location.hash = '#/settings';
  await wait(1200);
  const entry = document.querySelector('[data-testid="settings-to-help"]');
  if (entry === null) return { error: 'no help card in settings' };
  entry.click();
  await wait(1200);
  const screen = document.querySelector('[data-testid="help-screen"]');
  const topics = document.querySelectorAll('[data-testid="help-topic"]');
  const titles = [...topics].map((el) => text(el.querySelector('h2')));
  const search = document.querySelector('[data-testid="help-search"]');
  let searched = null;
  if (search !== null) {
    setValue(search, 'قسط');
    await wait(600);
    searched = {
      count: document.querySelectorAll('[data-testid="help-topic"]').length,
      first: text(document.querySelector('[data-testid="help-topic"] h2')),
    };
  }
  location.hash = '#/ask';
  await wait(1200);
  const input = document.querySelector('[data-testid="ask-input"]');
  const send = document.querySelector('[data-testid="ask-send"]');
  let bridge = null;
  let opened = null;
  if (input !== null && send !== null) {
    setValue(input, 'كيف أسجل دين جديد');
    await wait(200);
    send.click();
    for (let i = 0; i < 20 && document.querySelector('[data-testid="ask-help-bridge"]') === null; i += 1) {
      await wait(400);
    }
    const bridgeEl = document.querySelector('[data-testid="ask-help-bridge"]');
    const headline = text(document.querySelector('[data-testid="ask-headline"]'));
    bridge = { present: bridgeEl !== null, headline, line: text(bridgeEl) };
    const open = document.querySelector('[data-testid="ask-help-open"]');
    if (open !== null) {
      open.click();
      await wait(1200);
      opened = {
        screen: document.querySelector('[data-testid="help-screen"]') !== null,
        topics: document.querySelectorAll('[data-testid="help-topic"]').length,
      };
    }
  }
  return { screen: screen !== null, topicCount: topics.length, titles, searched, bridge, opened };
})()`;

/** The text a selector holds, empty when it is not on the page. */
const TEXT = (selector) =>
  `(() => { const el = document.querySelector('${selector}'); return el === null ? '' : el.textContent.replace(/\\s+/g, ' ').trim(); })()`;

/** Whether a selector is on the page, for the waits below. */
const HAS = (selector) => `document.querySelector('${selector}') !== null`;

/** Press a selector and wait, reporting whether it was there at all. */
const PRESS = (selector) => `(() => {
  const el = document.querySelector('${selector}');
  if (el === null) return { pressed: false };
  el.click();
  return { pressed: true };
})()`;

async function main() {
  const page = await findPage();
  if (page === null) {
    log('error', { stage: 'devtools', detail: 'no debuggable page after 60s' });
    process.exit(2);
  }
  log('page', { url: page.url, title: page.title });
  log('device', deviceInfo());
  const cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');

  const screen = await waitFor(cdp, SCREEN, 60000);
  log('screen', { screen });
  if (screen === null) {
    // A blank screen is not a slow screen: print what the page threw and what it shows, so the next run does not guess.
    log('page-blank', {
      errors: cdp.events.slice(0, 6),
      body:
        (await evaluate(cdp, '(document.body.innerText || "").replace(/\\s+/g, " ").slice(0, 300)')) ?? '',
      rootHtml: (await evaluate(cdp, 'document.body.innerHTML.length')) ?? 0,
    });
  }

  if (MODE === 'share-names') {
    // The statement: open the party, open its export bar, press share, and read what landed in the app's cache.
    await evaluate(cdp, `location.hash = '#/debts'; true`);
    await waitFor(cdp, HAS('[data-testid="party-row"]'), 20000);
    log(
      'share-statement-open-party',
      await evaluate(
        cdp,
        `(() => {
      const rows = [...document.querySelectorAll('[data-testid="party-row"]')];
      const row = rows[0];
      if (row === undefined) return { clicked: false };
      (row.querySelector('.qy-debts__row-hit') ?? row).click();
      return { clicked: true };
    })()`,
      ),
    );
    await waitFor(cdp, HAS('[data-testid="statement-format-pdf"]'), 20000);
    log('share-statement-press', await evaluate(cdp, PRESS('[data-testid="statement-action-share"]')));
    await sleep(7000);
    log('share-statement-file', deviceShared());

    // The saved copy: press download, then read the folder the merchant opens in his file manager.
    log('share-save-press', await evaluate(cdp, PRESS('[data-testid="statement-action-download"]')));
    await sleep(6000);
    log('share-saved-folder', deviceSavedNames());
    // What the app itself said after the download, and what the device holds where MediaStore would put it.
    log('share-save-note', await evaluate(cdp, TEXT('[data-testid="party-share-note"]')));
    log(
      'share-saved-fallback',
      (() => {
        try {
          const listing = execFileSync('adb', ['shell', 'ls', '-t', '/sdcard/Download'], {
            encoding: 'utf8',
            timeout: 20000,
          }).trim();
          return { names: listing.split('\n').slice(0, 10) };
        } catch (error) {
          return { error: String(error).slice(0, 160) };
        }
      })(),
    );

    // The receipt: back to the party, open a movement, open its card, press share for the PDF and for the image.
    await evaluate(cdp, `location.hash = '#/debts'; true`);
    await sleep(1500);
    await evaluate(
      cdp,
      `(() => {
      const rows = [...document.querySelectorAll('[data-testid="party-row"]')];
      const row = rows[0];
      if (row !== undefined) (row.querySelector('.qy-debts__row-hit') ?? row).click();
      return true;
    })()`,
    );
    await waitFor(cdp, HAS('[data-testid="statement-row"]'), 20000);
    log(
      'share-receipt-open-entry',
      await evaluate(
        cdp,
        `(() => {
      const rows = [...document.querySelectorAll('[data-testid="statement-row"]')];
      // The receipt lives on a real movement, not on the opening-balance row.
      const row = rows.find((item) => /سداد|دفعة|فاتورة/.test(item.innerText || '')) ?? rows[rows.length - 1];
      if (row === undefined) return { clicked: false };
      row.click();
      return { clicked: true, text: (row.innerText || '').replace(/\\s+/g, ' ').slice(0, 60) };
    })()`,
      ),
    );
    log('share-receipt-entry-view', await waitFor(cdp, HAS('[data-testid="entry-view"]'), 20000));
    log(
      'share-receipt-open-card',
      await evaluate(
        cdp,
        `(() => {
      const button =
        document.querySelector('[data-testid="entry-payment-receipt-image"]') ??
        document.querySelector('[data-testid="entry-debt-receipt-image"]');
      if (button === null) {
        const ids = [...document.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid'));
        return { pressed: false, ids: ids.slice(0, 30) };
      }
      button.click();
      return { pressed: true };
    })()`,
      ),
    );
    await sleep(2500);
    log('share-receipt-pdf-press', await evaluate(cdp, PRESS('[data-testid="receipt-share-pdf"]')));
    await sleep(7000);
    log('share-receipt-pdf-file', deviceShared());
    log('share-receipt-png-press', await evaluate(cdp, PRESS('[data-testid="receipt-share-whatsapp"]')));
    await sleep(7000);
    log('share-receipt-png-file', deviceShared());
    await screenshot(cdp, '6-share-names');
    cdp.close();
    process.exit(0);
  }

  if (MODE === 'help') {
    if (screen === 'onboarding') {
      const opened = await firstRun(cdp);
      if (!opened) {
        log('error', {
          stage: 'firstRun',
          detail: 'the book never opened; the help section could not be reached',
        });
        cdp.close();
        process.exit(3);
      }
    }
    await sleep(1500);
    log('help', await evaluate(cdp, HELP_DRIVE));
    await screenshot(cdp, '5-help');
    cdp.close();
    process.exit(0);
  }

  if (MODE === 'mic-offline') {
    if (screen === 'onboarding') {
      const opened = await firstRun(cdp);
      if (!opened) {
        log('error', { stage: 'firstRun', detail: 'the book never opened; the mic could not be pressed' });
        cdp.close();
        process.exit(3);
      }
    }
    await sleep(1500);
    const probe = await evaluate(cdp, MIC_PRESS);
    log('mic', probe);
    // Usable afterwards: the quick-add sheet still opens and still carries its fields.
    log('afterMic', await evaluate(cdp, OPEN_SHEET));
    const sheet = await waitFor(cdp, SHEET_READY, 15000);
    log('usable', { sheet: sheet === true });
    await screenshot(cdp, '4-mic-offline');
    cdp.close();
    process.exit(0);
  }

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

    // The three cases from his own phone, driven and printed rather than reasoned about.
    const legs = await createLegs({
      evaluate,
      log,
      sleep,
      deviceShared,
      deviceSavedNames,
      focusedWindow,
      deviceAuto,
      dismissSystemDialog,
      screenshot,
    }).runLegs(cdp);
    // A leg that could not reach the surface it checks is a failed probe, not a pass with a null in it: the run goes
    // red and says which leg, so an unproven screen is never counted as green.
    const unproven = Object.entries(legs ?? {}).filter(
      ([, result]) => result !== null && typeof result === 'object' && result.probeFailed === true,
    );
    if (unproven.length > 0) {
      // One line the shell can gate on: a probe that failed on the device fails the run, so an unproven screen can
      // never pass as green. The legs that are a report stay a report.
      log('probe-failure', {
        legs: unproven.map(([name]) => name),
        detail: 'a leg could not reach the surface it checks',
      });
      cdp.close();
      process.exit(5);
    }
  } else {
    log('relaunched', await evaluate(cdp, READ));
  }
  cdp.close();
}

main().catch((error) => {
  log('error', { stage: 'script', detail: String(error).slice(0, 400) });
  process.exit(1);
});

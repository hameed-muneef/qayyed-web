/* eslint-disable no-undef -- a Node script driven by the emulator runner, not app code. */
/**
 * The reminder proof: does a reminder become an alarm the phone owns, and does it survive the app being closed?
 *
 * The app is driven through its own screen (the reminders section of settings), and the answers are read off the device
 * with adb, because the question is not "did the app schedule something in memory" but "is there an alarm registered
 * with the OS, and did a notification appear while the app was not running".
 *
 * Commands:
 *   node scripts/checkup-notify.mjs enable <minutesAhead>   turn the daily reminder on, set it N minutes out, save
 *   node scripts/checkup-notify.mjs disable                 turn it off again and save
 *   node scripts/checkup-notify.mjs custom <minutesAhead>   add a custom reminder N minutes out
 *   node scripts/checkup-notify.mjs status                  print the device's alarms and notifications, change nothing
 *
 * Every command prints CHECKUP lines and never throws: a step that could not run says so in its own line.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';

const PACKAGE = 'app.qayyid.web';
const ENDPOINT = 'http://127.0.0.1:9222';
const COMMAND = process.argv[2] ?? 'status';
const MINUTES = Number.parseInt(process.argv[3] ?? '2', 10);

function log(kind, value) {
  console.log('CHECKUP ' + kind + ' ' + JSON.stringify(value));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function adb(args, timeout = 20000) {
  try {
    return execFileSync('adb', args, { encoding: 'utf8', timeout }).trim();
  } catch (error) {
    return 'ERROR ' + String(error).slice(0, 160);
  }
}

/** The alarms the OS is holding for this app: the proof that a reminder is scheduled rather than hoped for. */
function alarmLines() {
  const dump = adb(['shell', 'dumpsys', 'alarm']);
  const cmd = adb(['shell', 'cmd', 'alarm', 'dump']);
  const pick = (text) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.toLowerCase().includes('qayyid') || line.toLowerCase().includes('qayyed'))
      .slice(0, 6);
  return { dumpsys: pick(dump), cmd: pick(cmd) };
}

/** The notifications the OS is showing or holding for this app. */
function notificationLines() {
  const dump = adb(['shell', 'dumpsys', 'notification', '--noredact']);
  return dump
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.toLowerCase().includes('qayyid') || line.toLowerCase().includes('qayyed'))
    .slice(0, 8);
}

function processAlive() {
  const out = adb(['shell', 'pidof', PACKAGE]);
  return out === '' || out.startsWith('ERROR') ? null : out;
}

function permissionState() {
  const out = adb(['shell', 'dumpsys', 'package', PACKAGE]);
  const line = out.split('\n').find((row) => row.includes('POST_NOTIFICATIONS')) ?? '';
  return line.trim().slice(0, 160);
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
    await sleep(1000);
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
      if (message.error !== undefined) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const listeners = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === undefined) return;
    const handler = listeners.get(message.method);
    if (handler !== undefined) handler(message.params);
  });
  const on = (method, handler) => listeners.set(method, handler);
  return { send, on, close: () => socket.close() };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });
  if (result?.exceptionDetails !== undefined) {
    return { error: result.exceptionDetails.text ?? 'evaluate failed' };
  }
  return result?.result?.value ?? null;
}

async function waitFor(cdp, expression, timeoutMs, stepMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await evaluate(cdp, expression);
    } catch {
      last = null;
    }
    if (last !== null && last !== false && last !== '' && last !== undefined) return last;
    await sleep(stepMs);
  }
  return last;
}

async function screenshot(cdp, name) {
  try {
    await cdp.send('Page.enable');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const data = shot?.data ?? null;
    if (typeof data !== 'string') return null;
    const out = process.env.CHECKUP_OUT ?? 'checkup-out';
    await mkdir(out, { recursive: true });
    await writeFile(out + '/' + name, Buffer.from(data, 'base64'));
    return name;
  } catch {
    return null;
  }
}

/** The clock time `minutes` from now, as the app's time field wants it: HH:MM, local. */
function clockIn(minutes) {
  const at = new Date(Date.now() + minutes * 60_000);
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  return hh + ':' + mm;
}

function isoToday() {
  const now = new Date();
  return (
    String(now.getFullYear()) +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0')
  );
}

const SET_VALUE = `
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
`;

const OPEN_SETTINGS = `(() => { location.hash = '#/settings'; return location.hash; })()`;
const REMINDER_SECTION = `document.querySelector('[data-testid="settings-reminder"]') !== null`;

/** Turns the daily reminder on (or off) at a stated minute, through the screen's own controls. */
function setDaily(enable, clock) {
  return `(() => {
    ${SET_VALUE}
    const section = document.querySelector('[data-testid="settings-reminder"]');
    if (section === null) return { ok: false, reason: 'reminders section not on screen' };
    const box = section.querySelector('[data-testid="settings-reminder-enabled"]');
    if (box === null) return { ok: false, reason: 'daily toggle missing' };
    if (box.checked !== ${enable ? 'true' : 'false'}) box.click();
    const time = section.querySelector('[data-testid="settings-reminder-time"]');
    if (time === null) return { ok: false, reason: 'time field missing' };
    setValue(time, ${JSON.stringify(clock)});
    return { ok: true, checked: box.checked, time: time.value };
  })()`;
}

const CLICK_SAVE = `(() => {
  const save = document.querySelector('[data-testid="settings-reminder-save"]');
  if (save === null) return { ok: false, reason: 'save button missing' };
  if (save.disabled === true) return { ok: false, reason: 'save button disabled' };
  save.click();
  return { ok: true };
})()`;

const ADD_CUSTOM = (title, iso, clock) => `(() => {
  ${SET_VALUE}
  const box = document.querySelector('[data-testid="custom-reminders-box"]');
  if (box === null) return { ok: false, reason: 'custom reminders box missing' };
  const details = box.closest('details');
  if (details !== null && !details.open) details.open = true;
  const title = box.querySelector('[data-testid="custom-reminder-title"]');
  const date = box.querySelector('[data-testid="custom-reminder-date"]');
  const time = box.querySelector('[data-testid="custom-reminder-time"]');
  const add = box.querySelector('[data-testid="custom-reminder-add"]');
  if (title === null || date === null || time === null || add === null) {
    return { ok: false, reason: 'custom reminder fields missing' };
  }
  setValue(title, ${JSON.stringify(title)});
  setValue(date, ${JSON.stringify(iso)});
  setValue(time, ${JSON.stringify(clock)});
  add.click();
  return { ok: true };
})()`;

const READ_CUSTOM = `(() => {
  const box = document.querySelector('[data-testid="custom-reminders-box"]');
  const message = document.querySelector('[data-testid="custom-reminder-message"]');
  const items = Array.from(document.querySelectorAll('[data-testid="custom-reminders-box"] ~ * li, li')).map((el) => el.textContent ?? '');
  return { message: message?.textContent ?? null, items: items.slice(0, 5) };
})()`;

const BRIDGE_FACTS = `(() => {
  const cap = window.Capacitor;
  if (cap === undefined) return { capacitor: null };
  const plugins = cap.Plugins ?? {};
  return {
    platform: typeof cap.getPlatform === 'function' ? cap.getPlatform() : null,
    native: typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : null,
    localNotifications: typeof cap.isPluginAvailable === 'function' ? cap.isPluginAvailable('LocalNotifications') : null,
    exactAlarm: typeof cap.isPluginAvailable === 'function' ? cap.isPluginAvailable('ExactAlarm') : null,
    qayyedFiles: typeof cap.isPluginAvailable === 'function' ? cap.isPluginAvailable('QayyedFiles') : null,
    pluginKeys: Object.keys(plugins).slice(0, 20),
  };
})()`;

const REMINDER_MESSAGE = `(() => {
  const el = document.querySelector('[data-testid="settings-reminder-message"]');
  return el?.textContent ?? null;
})()`;

async function openReminders(cdp) {
  await evaluate(cdp, OPEN_SETTINGS);
  const found = await waitFor(cdp, REMINDER_SECTION, 20000);
  return found === true;
}

async function main() {
  if (COMMAND === 'status') {
    log('notify-status', {
      processAlive: processAlive(),
      permission: permissionState(),
      alarms: alarmLines(),
      notifications: notificationLines(),
    });
    return;
  }

  const page = await findPage();
  if (page === null) {
    log('notify-error', { stage: 'devtools', detail: 'no debuggable page' });
    process.exit(2);
  }
  const cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');

  const onReminders = await openReminders(cdp);
  log('notify-screen', { onReminders, url: await evaluate(cdp, 'location.hash') });
  if (!onReminders) {
    log('notify-error', { stage: 'screen', detail: 'the reminders section never appeared' });
    cdp.close();
    process.exit(3);
  }

  if (COMMAND === 'enable' || COMMAND === 'disable') {
    const clock = clockIn(Number.isFinite(MINUTES) ? MINUTES : 2);
    const before = alarmLines();
    log('notify-before', { clock, alarms: before });
    // What the page is made of at this moment, and what it says when the save runs: a save that throws, or a bridge that
    // is not there, is otherwise invisible from the outside.
    log('notify-bridge', await evaluate(cdp, BRIDGE_FACTS));
    const consoleLines = [];
    cdp.on('Runtime.consoleAPICalled', (params) => {
      const text = (params?.args ?? [])
        .map((arg) => (arg.value === undefined ? (arg.description ?? arg.type) : String(arg.value)))
        .join(' ');
      consoleLines.push(String(params?.type ?? 'log') + ': ' + text);
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      const detail = params?.exceptionDetails;
      consoleLines.push(
        'exception: ' + String(detail?.exception?.description ?? detail?.text ?? 'unknown').slice(0, 300),
      );
    });
    log('notify-set', await evaluate(cdp, setDaily(COMMAND === 'enable', clock)));
    // A person sets the switch and the time, then presses save. Doing all three in one tick hands the save the render
    // that was on screen before the switch moved, which is a save of the old state - so each step gets its own turn.
    await sleep(900);
    log('notify-save', await evaluate(cdp, CLICK_SAVE));
    await sleep(3000);
    log('notify-console', consoleLines.slice(0, 12));
    log('notify-message', await evaluate(cdp, REMINDER_MESSAGE));
    await sleep(1500);
    log('notify-after', {
      permission: permissionState(),
      processAlive: processAlive(),
      alarms: alarmLines(),
    });
    log('notify-shot', await screenshot(cdp, 'notify-' + COMMAND + '.png'));
  } else if (COMMAND === 'custom') {
    const clock = clockIn(Number.isFinite(MINUTES) ? MINUTES : 2);
    log('notify-custom-before', { clock, iso: isoToday(), alarms: alarmLines() });
    log('notify-custom-add', await evaluate(cdp, ADD_CUSTOM('تذكير تجربة الإشعار', isoToday(), clock)));
    await sleep(2500);
    log('notify-custom-read', await evaluate(cdp, READ_CUSTOM));
    await sleep(1500);
    log('notify-custom-after', { alarms: alarmLines() });
    log('notify-custom-shot', await screenshot(cdp, 'notify-custom.png'));
  }

  cdp.close();
}

main().catch((error) => {
  log('notify-error', { stage: 'script', detail: String(error).slice(0, 300) });
  process.exit(1);
});

/**
 * The three things Hameed reported from his own phone, driven on the emulator and printed as CHECKUP lines.
 *
 *  - the voice sentence, through the sheet's typed field, because an emulator has no voice to speak into;
 *  - the ask screen's movement sentence, which must be offered and must not write anything;
 *  - sharing the statement, where the intent's own contents are read rather than WhatsApp's screen.
 *
 * Every leg prints what it saw, including the parts it could not prove. A leg that cannot run says why.
 */

const SET_VALUE = `
  const setValue = (el, value) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  };
`;

export function createLegs({
  evaluate,
  log,
  sleep,
  deviceShared,
  deviceSavedNames,
  focusedWindow,
  deviceAuto,
  dismissSystemDialog,
  screenshot,
}) {
  const waitFor = async (cdp, expression, timeoutMs, stepMs = 600) => {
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
  };

  const HAS = (selector) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

  const TEXT = (selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  return el === null ? null : (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
})()`;

  /** Every input the open sheet shows, so a leg can report what was filled without guessing a class name. */
  const SHEET_FIELDS = `(() => {
  const panel = document.querySelector('.qy-cash__sheet-panel');
  if (panel === null) return null;
  const inputs = [...panel.querySelectorAll('input')].map((el) => ({ type: el.type, value: el.value }));
  const selects = [...panel.querySelectorAll('select')].map((el) => el.value);
  return { title: (panel.querySelector('.qy-cash__sheet-title')?.textContent ?? '').trim(), inputs, selects };
})()`;

  /**
   * Leg 1: the sentence Hameed said, through the typed field the same parser reads.
   *
   * The emulator cannot speak into the recognizer, so this proves the parse, the sheet and the currency warning - the
   * half that was never the problem - and leaves the recognizer itself to the voice-panel leg.
   */
  async function legVoiceSentence(cdp) {
    const open = await evaluate(
      cdp,
      `(() => {
      const button = document.querySelector('[data-testid="quick-btn-expense"]');
      if (button === null) return { error: 'no quick add button' };
      button.click();
      return { opened: true };
    })()`,
    );
    await waitFor(cdp, HAS('[data-testid="cash-sentence-input"]'), 15000);
    const typed = await evaluate(
      cdp,
      `(() => {
      const input = document.querySelector('[data-testid="cash-sentence-input"]');
      if (input === null) return { error: 'no typed-sentence field' };
      ${SET_VALUE}
      setValue(input, 'سجل عند محمد 20 ألف جنيه');
      const apply = document.querySelector('[data-testid="cash-sentence-apply"]');
      if (apply === null) return { error: 'no apply button' };
      if (apply.disabled) return { error: 'apply still disabled after typing' };
      apply.click();
      return { applied: true };
    })()`,
    );
    const sheet = await waitFor(cdp, HAS('[data-testid="quick-debt-party"]'), 15000);
    const fields = sheet === true ? await evaluate(cdp, SHEET_FIELDS) : null;
    const warning =
      sheet === true ? await evaluate(cdp, TEXT('[data-testid="debt-voice-safety-banner"]')) : null;
    log('leg1-sheet', {
      open,
      typed,
      sheetOpened: sheet === true,
      fields,
      warning,
    });

    if (sheet !== true) return { saved: false };

    const saved = await evaluate(
      cdp,
      `(() => {
      const save = document.querySelector('[data-testid="quick-debt-save"]');
      if (save === null) return { error: 'no save button' };
      save.click();
      return { clicked: true };
    })()`,
    );
    await sleep(3000);
    const after = await evaluate(
      cdp,
      `(() => ({
      toast: (document.querySelector('.qy-global-toast')?.textContent ?? '').trim(),
      sheetOpen: document.querySelector('[data-testid="quick-debt-party"]') !== null,
      body: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200),
    }))()`,
    );
    log('leg1-save', { saved, after });
    return { saved: true };
  }

  /** Leg 2: does the voice panel reach a recognizer answer, or does it hang on the language question? */
  async function legVoicePanel(cdp) {
    await evaluate(cdp, `location.hash = '#/ask'; true`);
    await waitFor(cdp, HAS('[data-testid="ask-mic"]'), 15000);
    const pressed = await evaluate(
      cdp,
      `(() => {
      const mic = document.querySelector('[data-testid="ask-mic"]');
      if (mic === null) return { error: 'no ask mic' };
      mic.click();
      return { clicked: true };
    })()`,
    );
    const started = Date.now();
    const diagnostic = await waitFor(cdp, TEXT('[data-testid="voice-diagnostic"]'), 12000, 400);
    const waitedMs = Date.now() - started;
    const panel = await evaluate(cdp, TEXT('[data-testid="voice-entry-status"]'));
    const phase = await evaluate(
      cdp,
      `(() => {
      const bar = document.querySelector('[data-testid="voice-entry-status"]');
      if (bar === null) return null;
      return bar.className;
    })()`,
    );
    // A machine with no microphone cannot diagnose a microphone: the offline fallback, with the panel saying so and the
    // bar leaving the listening state, is the correct behaviour there. The diagnostic branch stays unproven, not failed.
    const fallback = typeof phase === 'string' && phase.includes('qy-voice-bar--fallback');
    const saysOffline = typeof panel === 'string' && panel.includes('أوفلاين');
    const leftListening = typeof panel === 'string' && !panel.includes('جارٍ الاستماع');
    log('leg2-voice-panel', {
      pressed,
      waitedMs,
      reachedDiagnostic: diagnostic !== null,
      diagnostic,
      panel,
      barClass: phase,
      fallbackIsCorrect: fallback && saysOffline && leftListening,
    });
    // Leave nothing listening behind.
    await evaluate(
      cdp,
      `(() => {
      const stop = document.querySelector('[data-testid="voice-entry-status"] button');
      if (stop !== null) stop.click();
      return true;
    })()`,
    );
    await sleep(800);
    return {
      reachedDiagnostic: diagnostic !== null,
      fallback: fallback && saysOffline && leftListening,
      panelText: panel,
    };
  }

  /**
   * Leg 3: the chat sentence is offered, opens its review surface, and writes nothing on its own.
   *
   * The sentence «دفعت ٥٠٠ لمحمد» is a movement whose direction the words leave open, so the dock opens the full sheet
   * with its kind question rather than the quick card. The leg reads whichever surface really appears - the card, the
   * cash sheet or the debt sheet - answers the kind question with «مصروف» (money left the till), and reads the party,
   * the amount, the kind and the save control off what the sheet then shows.
   *
   * The surface is asked for twice before the probe is called failed: a timing miss on a slow emulator must not read as
   * a broken screen, and a second miss must not read as a pass. A failure prints what the screen held - the offer, the
   * dock's note, the toast and sheet counts, and anything the page threw - and fails the run.
   */
  async function legChatSentence(cdp) {
    const SENTENCE = 'دفعت ٥٠٠ لمحمد';

    const partiesNow = async () => {
      await evaluate(cdp, `location.hash = '#/debts'; true`);
      await waitFor(cdp, HAS('[data-testid="party-row"]'), 15000);
      return evaluate(
        cdp,
        `(() => [...document.querySelectorAll('[data-testid="party-row"]')].map((row) => (row.innerText || '').replace(/\\s+/g, ' ').trim()))()`,
      );
    };

    const screenNow = async () =>
      evaluate(cdp, `(() => (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300))()`);

    // What the review surface holds, read from whichever one is up. Values are read off the controls, not the words the
    // sentence came in with, so a sheet that opened empty cannot pass.
    const REVIEW = `(() => {
      const text = (el) => (el === null ? null : (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim());
      const value = (sel) => {
        const el = document.querySelector(sel);
        if (el === null) return null;
        const raw = 'value' in el && typeof el.value === 'string' ? el.value : text(el);
        return raw === null ? null : raw.replace(/\\s+/g, ' ').trim();
      };
      const card = document.querySelector('[data-testid="voice-quick-confirm"]');
      if (card !== null) {
        const save = card.querySelector('[data-testid="voice-quick-save"]');
        return {
          surface: 'quick-card',
          kind: text(card.querySelector('.qy-global-quick-kind')),
          amount: value('[data-testid="voice-quick-amount"]'),
          meta: value('[data-testid="voice-quick-meta"]'),
          save: save === null ? null : { present: true, disabled: save.disabled, label: text(save) },
          editControl: card.querySelector('[data-testid="voice-quick-edit"]') !== null,
        };
      }
      const panel = document.querySelector('.qy-cash__sheet-panel');
      if (panel !== null) {
        const pressed = (sel) => {
          const el = document.querySelector(sel);
          return el === null ? null : el.getAttribute('aria-pressed') === 'true';
        };
        const income = pressed('[data-testid="cashbook-kind-income"]');
        const expense = pressed('[data-testid="cashbook-kind-expense"]');
        const save = document.querySelector('[data-testid="cashbook-save"]');
        // A sheet whose sentence did not decide the kind asks that question first and keeps its save control back until
        // one is picked. The panel itself is the surface; the question is part of what it shows.
        return {
          surface: 'cash-sheet',
          title: text(document.querySelector('.qy-cash__sheet-title')),
          kindPrompt: text(document.querySelector('[data-testid="voice-kind-prompt"]')),
          kind: income === true ? 'INCOME' : expense === true ? 'EXPENSE' : null,
          amount: value('[data-testid="cashbook-amount"]'),
          party: value('[data-testid="cashbook-party"]'),
          category: value('[data-testid="cashbook-category"]'),
          date: value('[data-testid="cashbook-date"]'),
          currency: value('[data-testid="cashbook-active-entry-currency"]'),
          save: save === null ? null : { present: true, disabled: save.disabled, label: text(save) },
        };
      }
      if (document.querySelector('[data-testid="quick-debt-party"]') !== null) {
        return { surface: 'debt-sheet', party: value('[data-testid="quick-debt-party"]') };
      }
      return null;
    })()`;

    // What the screen holds when nothing opened: the offer itself, the dock's own failure note, any toast, and whatever
    // the page threw while the open control was pressed.
    const AFTERMATH = `(() => ({
      offerStillThere: document.querySelector('[data-testid="ask-movement-offer"]') !== null,
      offerText: (document.querySelector('[data-testid="ask-movement-offer"]')?.innerText ?? '').replace(/\\s+/g, ' ').trim(),
      handoffNote: (document.querySelector('.qy-bot__movement-note')?.innerText ?? '').replace(/\\s+/g, ' ').trim(),
      toasts: document.querySelectorAll('.qy-global-voice-toast').length,
      cashSheets: document.querySelectorAll('.qy-cash__sheet-panel').length,
      errors: (window.__qyErrors ?? []).slice(0, 5),
    }))()`;

    /** Send the sentence in the ask screen and press the offer's open control. */
    const sendSentence = async () => {
      await evaluate(cdp, `location.hash = '#/ask'; true`);
      await waitFor(cdp, HAS('[data-testid="ask-input"]'), 15000);
      await sleep(1200);
      const sent = await evaluate(
        cdp,
        `(() => {
        const input = document.querySelector('[data-testid="ask-input"]');
        if (input === null) return { error: 'no ask input' };
        ${SET_VALUE}
        setValue(input, ${JSON.stringify(SENTENCE)});
        const send = document.querySelector('[data-testid="ask-send"]');
        if (send === null) return { error: 'no send button' };
        send.click();
        return { sent: true };
      })()`,
      );
      const offer = await waitFor(cdp, HAS('[data-testid="ask-movement-offer"]'), 20000);
      const line = offer === true ? await evaluate(cdp, TEXT('.qy-bot__movement-line')) : null;
      const answer = await evaluate(
        cdp,
        `(() => {
        const node = document.querySelector('[data-testid="ask-answer"]');
        return node === null ? null : node.innerText.replace(/\\s+/g, ' ').slice(0, 200);
      })()`,
      );
      // A click handler that throws leaves the offer on screen and opens nothing. Collect what the page reports, so a
      // handoff that failed is named instead of guessed at.
      if (offer === true) {
        await evaluate(
          cdp,
          `(() => {
          window.__qyErrors = [];
          window.__qyErrorHook = (event) => {
            const reason = event && (event.message || event.reason || event.error);
            window.__qyErrors.push(String(reason === undefined ? 'unknown' : reason));
          };
          window.addEventListener('error', window.__qyErrorHook);
          window.addEventListener('unhandledrejection', window.__qyErrorHook);
          return true;
        })()`,
        );
      }
      let open = null;
      if (offer === true) {
        open = await evaluate(
          cdp,
          `(() => {
          const button = document.querySelector('[data-testid="ask-movement-open"]');
          if (button === null) return { error: 'no open button' };
          button.click();
          return { clicked: true };
        })()`,
        );
      }
      return { sent, offerShown: offer === true, line, lastBubble: answer, open };
    };

    /** The review surface for the sentence, opened from the ask screen. */
    const openSurface = async () => {
      const sent = await sendSentence();
      const surface = sent.offerShown === true ? await waitFor(cdp, REVIEW, 15000) : null;
      const aftermath = surface === null ? await evaluate(cdp, AFTERMATH) : null;
      return { sent, surface, aftermath };
    };

    /** From the card to the sheet it edits, and past the sheet's kind question when it asks one. */
    const toFullSheet = async (opened) => {
      let surface = opened;
      if (surface !== null && surface.surface === 'quick-card') {
        const edit = await evaluate(
          cdp,
          `(() => {
          const button = document.querySelector('[data-testid="voice-quick-edit"]');
          if (button === null) return { error: 'no edit control on the card' };
          button.click();
          return { clicked: true };
        })()`,
        );
        const sheetUp = await waitFor(
          cdp,
          `(() => (document.querySelector('.qy-cash__sheet-panel') === null ? null : true))()`,
          15000,
        );
        surface = sheetUp === true ? await evaluate(cdp, REVIEW) : null;
        log('leg3-sheet-fields', { edit, sheet: surface });
      } else {
        log('leg3-sheet-fields', { edit: null, sheet: surface });
      }
      // The sheet asks «النوع؟» when the sentence did not settle it, and holds the save control back until it is
      // answered. The merchant's answer for «دفعت ٥٠٠ لمحمد» is مصروف: money left the till.
      if (surface !== null && surface.surface === 'cash-sheet' && surface.kindPrompt !== null) {
        const picked = await evaluate(
          cdp,
          `(() => {
          const button = document.querySelector('[data-testid="voice-kind-expense"]');
          if (button === null) return { error: 'no expense choice in the kind question' };
          button.click();
          return { clicked: true };
        })()`,
        );
        await sleep(1200);
        surface = await evaluate(cdp, REVIEW);
        log('leg3-sheet-kind', { picked, sheet: surface });
      }
      return surface;
    };

    const before = await partiesNow();

    // 1) The sentence is offered, and opening it lands on a surface this leg can read. A timing miss gets one more try
    //    before the probe is called failed.
    let attempt = null;
    for (let round = 1; round <= 2; round += 1) {
      attempt = await openSurface();
      log('leg3-attempt', {
        round,
        offerShown: attempt.sent.offerShown,
        line: attempt.sent.line,
        surface: attempt.surface === null ? null : attempt.surface.surface,
        aftermath: attempt.aftermath,
      });
      if (attempt.surface !== null) break;
      await sleep(2000);
    }

    log('leg3-offer', attempt.sent);
    log('leg3-sheet', { opened: attempt.sent.open, sheet: attempt.surface, aftermath: attempt.aftermath });
    if (attempt.surface === null) {
      log('leg3-probe', {
        opened: false,
        sentence: SENTENCE,
        reason: 'the open control was pressed twice and no review surface appeared',
        offerLine: attempt.sent.line,
        aftermath: attempt.aftermath,
        screen: await screenNow(),
      });
      return { sheetOpened: false, surface: null, probeFailed: true, wroteNothing: null };
    }

    // 2) The card's «تعديل» and the sheet's kind question, so the fields the merchant would change are proven.
    const fullSheet = await toFullSheet(attempt.surface);

    // The sentence names a customer who owes the shop money, so the sheet must ask which of the two he meant before it
    // writes anything: money paid to him, or a payment against his account.
    const question = await evaluate(
      cdp,
      `(() => {
      const block = document.querySelector('[data-testid="cashbook-debt-route"]');
      if (block === null) return { shown: false };
      const save = document.querySelector('[data-testid="cashbook-save"]');
      return {
        shown: true,
        text: (block.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
        saveDisabled: save === null ? null : save.disabled,
        hasExpense: document.querySelector('[data-testid="cashbook-route-expense"]') !== null,
        hasPayment: document.querySelector('[data-testid="cashbook-route-payment"]') !== null,
      };
    })()`,
    );
    log('leg3-question', question);

    // 3) Close without saving: the offer must not have written anything on its own.
    await evaluate(
      cdp,
      `(() => {
      const close = document.querySelector('.qy-cash__close-btn');
      if (close !== null) close.click();
      return true;
    })()`,
    );
    await sleep(1200);
    const parties = await partiesNow();
    const wroteWife = Array.isArray(parties) && parties.some((row) => row.includes('مراتي'));
    const sameParties = Array.isArray(before) && Array.isArray(parties) && before.length === parties.length;
    log('leg3-nothing-written', { before, parties, sameParties, wifePartyPresent: wroteWife });

    // 4) The payment route itself: choosing «دفعة على حسابه» and saving must move the receivable by the amount.
    let moved = null;
    if (question.shown === true) {
      const again = await openSurface();
      const sheet = again.surface === null ? null : await toFullSheet(again.surface);
      const route =
        sheet === null
          ? null
          : await waitFor(
              cdp,
              `(() => (document.querySelector('[data-testid="cashbook-route-payment"]') === null ? null : true))()`,
              8000,
            );
      if (route === true) {
        await evaluate(
          cdp,
          `(() => {
          const pay = document.querySelector('[data-testid="cashbook-route-payment"]');
          if (pay !== null) pay.click();
          return true;
        })()`,
        );
        await sleep(800);
        await evaluate(
          cdp,
          `(() => {
          const save = document.querySelector('[data-testid="cashbook-save"]');
          if (save !== null) save.click();
          return true;
        })()`,
        );
        // A payment in a currency the party's balance is not kept in must ask before it writes. The leg reads that
        // sentence off the phone, presses «تأكيد», and only then reads the book.
        const crossAsk = await waitFor(
          cdp,
          `(() => {
            const block = document.querySelector('[data-testid="cross-currency-ask"]');
            if (block === null) return null;
            const line = document.querySelector('[data-testid="cross-currency-line"]');
            return { line: (line?.innerText ?? '').replace(/\\s+/g, ' ').trim() };
          })()`,
          6000,
        );
        let crossConfirmed = null;
        if (crossAsk !== null) {
          crossConfirmed = await evaluate(
            cdp,
            `(() => {
            const button = document.querySelector('[data-testid="cross-currency-confirm"]');
            if (button === null) return { error: 'no confirm control on the cross-currency line' };
            button.click();
            return { clicked: true };
          })()`,
          );
        }
        log('leg3-cross-currency', { asked: crossAsk !== null, ask: crossAsk, confirmed: crossConfirmed });
        await sleep(3500);
      }
      moved = { routePaymentOffered: route === true, after: await partiesNow() };
    }
    log('leg3-payment-route', moved);

    return {
      sheetOpened: true,
      surface: attempt.surface.surface,
      kindPromptAsked: attempt.surface.kindPrompt !== null && attempt.surface.kindPrompt !== undefined,
      fields: fullSheet,
      saveControl: fullSheet === null ? null : fullSheet.save,
      probeFailed: false,
      wroteNothing: sameParties && !wroteWife,
      wroteWife,
    };
  }

  /**
   * Leg 9: closing the day, on the phone.
   *
   * Five browser journeys are fixme'd around the closing panel because it moved behind a tool, so nothing has driven it on
   * a device. This opens the closing sheet, reads the expected figure, counts that figure, saves, and reads back what the
   * screen says the closing was — or reports the blocked state and its blockers, which is the honest other outcome.
   */
  async function legClosing(cdp) {
    try {
      await evaluate(cdp, `location.hash = '#/cashbook'; true`);
      await waitFor(cdp, HAS('[data-testid="cashbook-tool-closing"]'), 15000);
      const opened = await evaluate(
        cdp,
        `(() => {
        const tool = document.querySelector('[data-testid="cashbook-tool-closing"]');
        if (tool === null) return { error: 'no closing tool' };
        tool.click();
        return { clicked: true };
      })()`,
      );
      const panel = await waitFor(cdp, HAS('[data-testid="cashbook-closing"]'), 15000);
      const expected = await evaluate(cdp, TEXT('[data-testid="cashbook-closing-expected"]'));
      const blocked = await evaluate(cdp, TEXT('[data-testid="cashbook-closing-blocked"]'));
      const blockers = await evaluate(
        cdp,
        `(() => [...document.querySelectorAll('[data-testid^="cashbook-closing-blocker-"]')].map((el) => (el.innerText || '').replace(/\\s+/g, ' ').trim()))()`,
      );
      if (blocked !== null) {
        log('leg9-closing', { opened, panel, blocked: true, blockedText: blocked, blockers });
        return { opened: panel === true, saved: false, blocked: true, blockers };
      }
      // The counted figure is the expected one, so the difference the screen reports is a real zero and not a typo.
      const digits = (expected ?? '').replace(/[^0-9.]/g, '');
      const typed = await evaluate(
        cdp,
        `(() => {
        const input = document.querySelector('[data-testid="cashbook-closing-counted"]');
        if (input === null) return { error: 'no counted field' };
        ${SET_VALUE}
        setValue(input, ${JSON.stringify(digits)});
        return { typed: true };
      })()`,
      );
      const saved = await evaluate(
        cdp,
        `(() => {
        const save = document.querySelector('[data-testid="cashbook-closing-save"]');
        if (save === null) return { error: 'no save button' };
        save.click();
        return { clicked: true };
      })()`,
      );
      await sleep(3000);
      const after = {
        status: await evaluate(cdp, TEXT('[data-testid="cashbook-closing-status"]')),
        counted: await evaluate(cdp, TEXT('[data-testid="cashbook-closing-counted-value"]')),
        difference: await evaluate(cdp, TEXT('[data-testid="cashbook-closing-difference"]')),
        last: await evaluate(cdp, TEXT('[data-testid="cashbook-closing-last"]')),
        refusal: await evaluate(cdp, TEXT('[data-testid="refusal"]')),
      };
      log('leg9-closing', { opened, panel, expected, typed, saved, after });
      return {
        opened: panel === true,
        saved: after.status !== null,
        status: after.status,
        difference: after.difference,
      };
    } catch (error) {
      log('leg9-closing', { error: String(error).slice(0, 200) });
      return { error: String(error).slice(0, 200) };
    }
  }

  /**
   * Leg 8: the direction questions, asked on the phone and answered by the app.
   *
   * The unit tests prove the layer; this proves what a merchant actually sees when he types the sentence on the device.
   * Each question is asked in the same ask screen, and the reply is read off the last bubble. It runs after leg 3, which
   * saves a payment against «محمد», so the two movement questions have a party the book really holds.
   */
  async function legDirection(cdp) {
    try {
      await evaluate(cdp, `location.hash = '#/ask'; true`);
      await waitFor(cdp, HAS('[data-testid="ask-input"]'), 15000);
      await sleep(1200);

      // The thread's assistant rows are counted, not just their text: two questions in a row can honestly produce the
      // same words, and a text comparison would read that as no answer at all.
      const ANSWER_COUNT = `document.querySelectorAll('.qy-bot__row--assistant').length`;
      const LAST_ANSWER = `(() => {
        const rows = [...document.querySelectorAll('.qy-bot__row--assistant')];
        const last = rows.length === 0 ? null : rows[rows.length - 1];
        return last === null ? null : last.innerText.replace(/\\s+/g, ' ').trim().slice(0, 260);
      })()`;
      const typeAndSend = async (question) => {
        const code = `(() => {
        const input = document.querySelector('[data-testid="ask-input"]');
        if (input === null) return { error: 'no ask input' };
        ${SET_VALUE}
        setValue(input, ${JSON.stringify(question)});
        const send = document.querySelector('[data-testid="ask-send"]');
        if (send === null) return { error: 'no send button' };
        send.click();
        return { sent: true };
      })()`;
        return evaluate(cdp, code);
      };
      const waitForAnswer = async (before) =>
        waitFor(cdp, `(() => { const n = ${ANSWER_COUNT}; return n > ${before} ? n : null; })()`, 20000);

      const askOne = async (question) => {
        const before = await evaluate(cdp, ANSWER_COUNT);
        const sent = await typeAndSend(question);
        let grew = await waitForAnswer(before);
        let retried = false;
        if (grew === null) {
          // One retry: a click that lands while the screen is still settling is a timing miss, not a missing answer.
          retried = true;
          await sleep(1200);
          const again = await typeAndSend(question);
          if (again?.sent !== true) {
            log('leg8-probe-failure', { question, error: again?.error ?? 'the second send did not happen' });
            return { question, answered: false, probeFailed: true, error: again?.error ?? 'no second send' };
          }
          grew = await waitForAnswer(before);
        }
        if (grew === null) {
          const error = `no new answer after 20s and one retry (rows before ${before})`;
          log('leg8-probe-failure', { question, error });
          return { question, answered: false, probeFailed: true, error };
        }
        const text = await evaluate(cdp, LAST_ANSWER);
        log('leg8-answer', { question, sent: sent?.sent === true, retried, answered: true, answer: text });
        return { question, retried, answered: text !== null, answer: text ?? '' };
      };

      const questions = [
        // «علي» as the obligation and «علي» as a person.
        'كم علي دين',
        'كم دين علي',
        // The two sides of the whole book, and the bare pronoun that must ask who rather than total.
        'كم لي عند الناس',
        'كم علي للناس',
        'كم له عندي',
        // Both sides in one question: the three figures.
        'كم لي وكم علي',
        // Money in from a party the book holds, and money out to him.
        'محمد دفع لي كم',
        'دفعت لمحمد كم',
        // A person the book does not hold: the answer must refuse rather than total.
        'كم باقي عند خالد',
        // His own period questions, the two the acceptance set once scored wrong and the two whose span the app missed.
        'كم صرفت هذا الشهر يا خبير',
        'كم خرجت زلط هذا الأسبوع',
        'كم قد صرفنا خلال الأسبوع هذا',
        'كم دخلنا فلوس من الصباح',
        // Three dialect sentences that used to fall through: the obligation with the addressed pronoun, what people hold
        // said the Egyptian way, and the two sides of the debts compared.
        'كم عليك',
        'الناس اللي عندهم ليك كام',
        'كم الفرق بين اللي لك واللي عليك',
      ];
      const answers = [];
      for (const question of questions) answers.push(await askOne(question));

      const has = (index, needle) => answers[index]?.answer.includes(needle) === true;
      // The app words the payables side its own way («ما عليك …» when there is none), so both wordings count as the side.
      const payablesSaid = (index) => has(index, 'عليك للناس') || has(index, 'ما عليك');
      const summary = {
        pronounIsPayables: payablesSaid(0),
        // «كم دين علي» is the precedence he settled and asked us not to change: the phone answers it as the obligation,
        // not as a person called علي, so the leg checks that reading instead of expecting a party refusal it never gives.
        aliIsTheObligation: payablesSaid(1),
        receivablesSide: has(2, 'لك عند الناس') || has(2, 'الديون اللي لك'),
        payablesSide: payablesSaid(3),
        barePronounAsksWho: has(4, 'ما فهمت') || has(4, 'أي عميل'),
        netThreeFigures: has(5, 'الصافي') && has(5, 'لك عليه') && has(5, 'له عندك'),
        moneyInFromParty: has(6, 'استلمت من محمد') || has(6, 'ما في تحصيل مسجّل من محمد'),
        moneyOutToParty: has(7, 'دفعت لمحمد') || has(7, 'ما في سداد مسجّل لمحمد'),
        unknownPartyRefused: answers[8]?.answer.includes('ما لقيت حساباً') === true,
        // The words around a question must not move its answer: «يا خبير» after it and «زلط» inside it still answer.
        monthSpendAnswered: has(9, 'هذا الشهر'),
        weekSpendAnswered: has(10, 'هذا الأسبوع'),
        // A span said noun-first («الأسبوع هذا») or as a time of day («من الصباح») must not fall back to the month.
        weekSpanRead: has(11, 'هذا الأسبوع') && !has(11, 'هذا الشهر'),
        morningIsToday: has(12, 'اليوم') && !has(12, 'هذا الشهر'),
        // The three dialect sentences, each on the side it names.
        aliWithAddressAnswered: has(13, 'عليك'),
        peopleHoldAnswered: has(14, 'لك'),
        bothDebtSidesAnswered: has(15, 'الصافي') && !has(15, 'صرفت'),
        // A question the probe could not get an answer for is reported as a probe failure, never counted as an answer.
        probeFailures: answers
          .filter((entry) => entry.probeFailed === true)
          .map((entry) => ({ question: entry.question, error: entry.error })),
        answers,
      };
      log('leg8-direction', summary);
      return summary;
    } catch (error) {
      // A leg that cannot run says why rather than taking the rest of the checkup down with it.
      log('leg8-direction', { error: String(error).slice(0, 200) });
      return { error: String(error).slice(0, 200) };
    }
  }

  /**
   * Leg 4: what the share button actually hands the phone.
   *
   * The browser's share call does not exist in the Capacitor WebView, so the app now writes the PDF to the app cache and
   * hands the system chooser its URI. That means the old stub of navigator.share would record nothing: it is not the
   * path the phone takes. This leg stubs the native plugin instead, records what it was handed, and then reads the file
   * off the device through adb, so the proof is "a real PDF exists on the phone and its URI was shared", not "a browser
   * function was called".
   */
  async function legShare(cdp) {
    // The statement: the party's export bar, then the share button that exists today (statement-action-share).
    await evaluate(cdp, `location.hash = '#/debts'; true`);
    await waitFor(cdp, HAS('[data-testid="party-row"]'), 15000);
    const target = await evaluate(
      cdp,
      `(() => {
      const rows = [...document.querySelectorAll('[data-testid="party-row"]')];
      const row = rows.find((item) => (item.innerText || '').includes('محمد')) ?? rows[0];
      if (row === undefined) return { error: 'no party row' };
      const hit = row.querySelector('.qy-debts__row-hit') ?? row;
      hit.click();
      return { clicked: true, text: (row.innerText || '').replace(/\\s+/g, ' ').slice(0, 80) };
    })()`,
    );
    // The share button sits in the statement's action bar; some builds hide it behind the export toggle first.
    const opened = await evaluate(
      cdp,
      `(() => {
      const toggle = document.querySelector('[data-testid="party-unified-export-open"]');
      if (toggle !== null) toggle.click();
      return toggle !== null;
    })()`,
    );
    const onStatement = await waitFor(cdp, HAS('[data-testid="statement-action-share"]'), 15000);
    const pressed = await evaluate(
      cdp,
      `(() => {
      const button = document.querySelector('[data-testid="statement-action-share"]');
      if (button === null) return { error: 'no statement share button' };
      button.click();
      return { clicked: true };
    })()`,
    );
    await sleep(6000);
    const shared = deviceShared();
    const focus = focusedWindow();
    const note = await evaluate(cdp, TEXT('[data-testid="party-share-note"]'));
    log('leg4-share', { target, opened, onStatement, pressed, shared, focus, note });

    // The receipt: save a payment from the party's own form, which opens its entry view, and share that receipt.
    await evaluate(cdp, `location.hash = '#/debts'; true`);
    await waitFor(cdp, HAS('[data-testid="party-row"]'), 15000);
    const intoParty = await evaluate(
      cdp,
      `(() => {
      const rows = [...document.querySelectorAll('[data-testid="party-row"]')];
      const row = rows.find((item) => (item.innerText || '').includes('محمد')) ?? rows[0];
      if (row === undefined) return { error: 'no party row' };
      (row.querySelector('.qy-debts__row-hit') ?? row).click();
      return { opened: true };
    })()`,
    );
    const inParty = await waitFor(cdp, HAS('[data-testid="party-view"]'), 12000);
    // «سداد جديد» is the second action on a customer's card: a payment, which is the receipt this leg is about.
    const openedForm = await evaluate(
      cdp,
      `(() => {
      const actions = [...document.querySelectorAll('.qy-debts__actions button')];
      const payment = actions.find((button) => (button.textContent || '').includes('سداد')) ?? actions[1];
      if (payment === undefined) return { error: 'no payment button' };
      payment.click();
      return { clicked: true, text: (payment.textContent || '').trim() };
    })()`,
    );
    const inForm = await waitFor(cdp, HAS('[data-testid="entry-form"]'), 12000);
    const filled = await evaluate(
      cdp,
      `(() => {
      const form = document.querySelector('[data-testid="entry-form"]');
      if (form === null) return { error: 'no form' };
      const input = form.querySelector('input[placeholder="0"]');
      if (input === null) return { error: 'no amount field' };
      ${SET_VALUE}
      setValue(input, '250');
      return { typed: true };
    })()`,
    );
    const saved = await evaluate(
      cdp,
      `(() => {
      const form = document.querySelector('[data-testid="entry-form"]');
      if (form === null) return { error: 'no form' };
      const submit = form.querySelector('button[type="submit"]');
      if (submit === null) return { error: 'no save button' };
      submit.click();
      return { clicked: true };
    })()`,
    );
    const inEntry = await waitFor(cdp, HAS('[data-testid="entry-view"]'), 15000);
    const pressedReceipt = await evaluate(
      cdp,
      `(() => {
      const button =
        document.querySelector('[data-testid="entry-payment-receipt-image"]') ??
        document.querySelector('[data-testid="entry-debt-receipt-image"]') ??
        document.querySelector('[data-testid="entry-payment-receipt"]');
      if (button === null) return { error: 'no receipt button' };
      button.click();
      return { clicked: true };
    })()`,
    );
    const receiptModal = await waitFor(cdp, HAS('[data-testid="receipt-share-modal"]'), 12000);
    // The card itself: whether the PNG rendered is the fact that decides every branch below.
    const receiptCard = await evaluate(
      cdp,
      `(() => {
      const image = document.querySelector('[data-testid="receipt-card-img"]');
      const preparing = (document.querySelector('[data-testid="receipt-share-modal"]')?.innerText ?? '').includes('جارٍ تجهيز معاينة');
      return image === null ? { rendered: false, preparing } : { rendered: true, preparing, width: image.naturalWidth };
    })()`,
    );
    const receiptSharedBefore = deviceShared();
    const pressedReceiptShare = await evaluate(
      cdp,
      `(() => {
      const button =
        document.querySelector('[data-testid="receipt-share-whatsapp"]') ??
        document.querySelector('[data-testid="receipt-share-pdf"]');
      if (button === null) return { error: 'no receipt share button' };
      button.click();
      return { clicked: true };
    })()`,
    );
    await sleep(6000);
    const receiptShared = deviceShared();
    // What the modal itself said, and what landed in the folder a save would use: the three branches of this path
    // (shared to the chooser, fell back to a save, or had no image to hand over) look different here.
    const receiptFeedback = await evaluate(
      cdp,
      `(() => {
      const modal = document.querySelector('[data-testid="receipt-share-modal"]');
      if (modal === null) return null;
      const note = modal.querySelector('.qy-uexp__note, [role="status"]');
      const text = (note?.innerText ?? '').replace(/\\s+/g, ' ').trim();
      return text === '' ? null : text;
    })()`,
    );
    const receiptSaved = deviceSavedNames();
    log('leg4-receipt', {
      intoParty,
      inParty,
      openedForm,
      inForm,
      filled,
      saved,
      inEntry,
      pressedReceipt,
      receiptModal,
      receiptCard,
      pressedReceiptShare,
      sharedBefore: receiptSharedBefore,
      shared: receiptShared,
      feedback: receiptFeedback,
      savedFolder: receiptSaved,
    });

    return {
      shared: shared.newest !== null,
      fileOnDevice: (shared.bytes ?? 0) > 0,
      head: shared.head ?? null,
      receiptModal: receiptModal === true,
      receiptFile: receiptShared.newest ?? null,
      receiptHead: receiptShared.head ?? null,
    };
  }

  /**
   * Leg 5: the automatic backup card, on the screen the merchant would use.
   *
   * A card nobody has seen is not done, and this is the screen that protects the whole book. The leg opens
   * Settings → backup, switches automatic backup on, records that the recovery key is handed over at that moment with a
   * copy button and the warning, presses write-now, and then asks the device for the file it produced: its name, its
   * size, and the container's own magic bytes. The key itself is reported by shape only - its length and its groups -
   * never printed.
   */
  async function legAutoBackup(cdp) {
    // The share leg leaves the system chooser on top of the app, so it is closed first: this leg is about the card, and
    // a screenshot of a chooser would prove nothing about it.
    if (typeof dismissSystemDialog === 'function') dismissSystemDialog();
    await sleep(1500);
    await evaluate(cdp, `location.hash = '#/settings/backup'; true`);
    const card = await waitFor(cdp, HAS('[data-testid="backup-auto"]'), 25000);
    if (card !== true) return { card: false };
    const opened = await evaluate(
      cdp,
      `(() => {
      const root = document.querySelector('[data-testid="backup-auto"]');
      const toggle = root === null ? null : root.querySelector('[data-testid="backup-auto-toggle"]');
      return {
        toggleText: toggle === null ? null : (toggle.innerText || '').trim(),
        hasNow: root !== null && root.querySelector('[data-testid="backup-auto-now"]') !== null,
        last: (document.querySelector('[data-testid="backup-auto-last"]')?.innerText ?? '').trim(),
        phoneOnly: (root?.innerText ?? '').includes('تطبيق الهاتف فقط'),
      };
    })()`,
    );
    // Only switch it on if it is off: a reinstall over an existing install keeps the device state, and pressing the
    // toggle again would turn it off and prove the opposite of what this leg is for.
    const alreadyOn = (opened.toggleText ?? '').includes('إيقاف');
    if (!alreadyOn) {
      await evaluate(
        cdp,
        `(() => {
      const root = document.querySelector('[data-testid="backup-auto"]');
      const toggle = root === null ? null : root.querySelector('[data-testid="backup-auto-toggle"]');
      if (toggle !== null) toggle.click();
      return true;
    })()`,
      );
    }
    // The key is handed over here, at the switch, not buried on the card afterwards.
    const keyShown = await waitFor(cdp, HAS('[data-testid="backup-auto-key-once"]'), 15000);
    const key = await evaluate(
      cdp,
      `(() => {
      const text = document.querySelector('[data-testid="backup-auto-key-once-text"]');
      const root = document.querySelector('[data-testid="backup-auto-key-once"]');
      const value = text === null ? '' : (text.innerText || '').trim();
      return {
        shown: text !== null,
        length: value.length,
        groups: value === '' ? 0 : value.split('-').length,
        hasCopy: root !== null && root.querySelector('[data-testid="backup-auto-key-copy"]') !== null,
        warns: (root?.innerText ?? '').includes('لا تُفتح'),
      };
    })()`,
    );
    await sleep(2500);
    const afterSwitch = await evaluate(
      cdp,
      `(() => ({
        last: (document.querySelector('[data-testid="backup-auto-last"]')?.innerText ?? '').trim(),
        message: (document.querySelector('[data-testid="backup-auto-message"]')?.innerText ?? '').trim(),
        hasNow: document.querySelector('[data-testid="backup-auto-now"]') !== null,
        hasShare: document.querySelector('[data-testid="backup-auto-share"]') !== null,
      }))()`,
    );
    const pressedNow = await evaluate(
      cdp,
      `(() => {
      const button = document.querySelector('[data-testid="backup-auto-now"]');
      if (button === null) return { clicked: false };
      button.click();
      return { clicked: true };
    })()`,
    );
    await sleep(5000);
    const afterNow = await evaluate(
      cdp,
      `(() => ({
        message: (document.querySelector('[data-testid="backup-auto-message"]')?.innerText ?? '').trim(),
        last: (document.querySelector('[data-testid="backup-auto-last"]')?.innerText ?? '').trim(),
        fileName: [...document.querySelectorAll('[data-testid="backup-auto"] .qy-code')]
          .map((el) => (el.innerText || '').trim())
          .join(' | '),
      }))()`,
    );
    const keyShot = typeof screenshot === 'function' ? await screenshot(cdp, '4-backup-card-key.png') : null;
    // Scrolled to the very bottom: does the last card clear the bottom bar and the raised microphone, or does it run
    // under them? Measured rather than eyeballed, and photographed for the record.
    await evaluate(
      cdp,
      `(() => { window.scrollTo(0, document.documentElement.scrollHeight); return true; })()`,
    );
    await sleep(1500);
    const clearance = await evaluate(
      cdp,
      `(() => {
      const card = document.querySelector('[data-testid="backup-auto"]');
      const nav = document.querySelector('.qy-nav');
      const mic = document.querySelector('.qy-voice-bar') ?? document.querySelector('[data-testid="voice-fab"]');
      const box = card === null ? null : card.getBoundingClientRect();
      const bar = nav === null ? null : nav.getBoundingClientRect();
      const mike = mic === null ? null : mic.getBoundingClientRect();
      return {
        cardBottom: box === null ? null : Math.round(box.bottom),
        navTop: bar === null ? null : Math.round(bar.top),
        micTop: mike === null ? null : Math.round(mike.top),
        viewport: window.innerHeight,
        clearsNav: box !== null && bar !== null ? box.bottom <= bar.top : null,
        clearsMic: box !== null && mike !== null ? box.bottom <= mike.top : null,
      };
    })()`,
    );
    const bottomShot =
      typeof screenshot === 'function' ? await screenshot(cdp, '5-backup-card-bottom.png') : null;
    const onDevice = deviceAuto();
    log('leg5-backup', {
      keyShot,
      bottomShot,
      clearance,
      opened,
      keyShown: keyShown === true,
      key,
      afterSwitch,
      pressedNow,
      afterNow,
      onDevice,
    });
    return {
      card: true,
      keyHandedOver: key.shown === true && key.hasCopy === true,
      wrote: pressedNow.clicked === true,
      fileOnDevice: (onDevice.bytes ?? 0) > 0,
      magic: onDevice.head ?? null,
    };
  }

  /**
   * Leg 6: why the section heading runs off the screen edge.
   *
   * The browser at 390px does not reproduce it, so the numbers have to come from the device: the viewport, the document's
   * scroll width, the horizontal scroll offset, and the geometry and computed style of every section header on the backup
   * screen. The leg reports them and nothing else - it is a measurement, not a guess.
   */
  async function legHeaderGeometry(cdp) {
    await evaluate(cdp, `location.hash = '#/settings/backup'; true`);
    await sleep(1500);
    const geometry = await evaluate(
      cdp,
      `(() => {
      const round = (value) => Math.round(value * 10) / 10;
      const heads = [...document.querySelectorAll('.qy-section__head')].map((head) => {
        const title = head.querySelector('.qy-section__title');
        const icon = head.querySelector('.qy-section__icon');
        const headBox = head.getBoundingClientRect();
        const titleBox = title === null ? null : title.getBoundingClientRect();
        const iconBox = icon === null ? null : icon.getBoundingClientRect();
        const style = title === null ? null : getComputedStyle(title);
        const headStyle = getComputedStyle(head);
        return {
          title: title === null ? null : (title.textContent || '').slice(0, 34),
          head: { left: round(headBox.left), right: round(headBox.right), width: round(headBox.width) },
          titleBox: titleBox === null ? null : { left: round(titleBox.left), right: round(titleBox.right), width: round(titleBox.width), scrollWidth: title.scrollWidth },
          iconBox: iconBox === null ? null : { left: round(iconBox.left), right: round(iconBox.right) },
          titleStyle: style === null ? null : { fontSize: style.fontSize, whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap, direction: style.direction, minWidth: style.minWidth },
          headStyle: { paddingInlineStart: headStyle.paddingInlineStart, paddingInlineEnd: headStyle.paddingInlineEnd, direction: headStyle.direction },
        };
      });
      const widest = [...document.querySelectorAll('body *')]
        .map((el) => ({ el, box: el.getBoundingClientRect() }))
        .filter((item) => item.box.width > 0 && (item.box.right > window.innerWidth + 1 || item.box.left < -1))
        .slice(0, 6)
        .map((item) => ({
          tag: item.el.tagName.toLowerCase(),
          cls: (item.el.className || '').toString().slice(0, 40),
          text: (item.el.textContent || '').trim().slice(0, 30),
          left: round(item.box.left),
          right: round(item.box.right),
          width: round(item.box.width),
        }));
      const scroller = document.scrollingElement;
      return {
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        scrollLeft: scroller === null ? null : scroller.scrollLeft,
        windowScrollX: window.scrollX,
        rootFontSize: getComputedStyle(document.documentElement).fontSize,
        bodyDirection: getComputedStyle(document.body).direction,
        overflow: widest,
        heads,
      };
    })()`,
    );
    const shot = typeof screenshot === 'function' ? await screenshot(cdp, '6-header-geometry.png') : null;
    log('leg6-header', { shot, geometry });
    return {
      overflows: geometry.scrollWidth > geometry.clientWidth,
      scrollWidth: geometry.scrollWidth,
      clientWidth: geometry.clientWidth,
    };
  }

  /**
   * Why the card head is not inset like the card under it.
   *
   * The geometry leg proved the page does not overflow and that the title box ends exactly at the screen edge, but the
   * computed padding of the head came back 0px while the stylesheet's `.qy-section__head` carries the spacing token. So
   * the question is which rule wins on that element, and where it sits in the tree. This prints both: every stylesheet
   * rule whose selector matches the head and that touches padding or direction, and the box of every ancestor up to the
   * screen, with its computed padding - which is what tells "outside the card's inset" from "inside it".
   */
  async function legHeadRules(cdp) {
    await evaluate(cdp, `location.hash = '#/settings/backup'; true`);
    await sleep(1500);
    const report = await evaluate(
      cdp,
      `(() => {
      const round = (value) => Math.round(value * 10) / 10;
      const head = document.querySelector('.qy-section__head');
      if (head === null) return { found: false };
      const rules = [];
      const walk = (list, sheet) => {
        for (const rule of Array.from(list)) {
          if (rule.cssRules !== undefined && rule.selectorText === undefined) {
            walk(rule.cssRules, sheet);
            continue;
          }
          if (typeof rule.selectorText !== 'string') continue;
          let matches = false;
          try {
            matches = head.matches(rule.selectorText);
          } catch {
            matches = false;
          }
          if (!matches) continue;
          const style = rule.style;
          const padding = ['padding', 'padding-inline', 'padding-inline-start', 'padding-inline-end', 'padding-left', 'padding-right']
            .map((name) => (style.getPropertyValue(name) === '' ? null : name + ':' + style.getPropertyValue(name)))
            .filter((entry) => entry !== null);
          const layout = ['direction', 'display', 'justify-content', 'margin-inline', 'margin']
            .map((name) => (style.getPropertyValue(name) === '' ? null : name + ':' + style.getPropertyValue(name)))
            .filter((entry) => entry !== null);
          if (padding.length === 0 && layout.length === 0) continue;
          rules.push({
            href: sheet !== null && sheet.href !== null ? sheet.href.split('/').pop() : 'inline',
            selector: rule.selectorText,
            padding,
            layout,
          });
        }
      };
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          walk(sheet.cssRules, sheet);
        } catch {
          rules.push({ href: sheet.href, selector: '(cross-origin)', padding: [], layout: [] });
        }
      }
      const chain = [];
      let node = head;
      for (let depth = 0; depth < 6 && node !== null; depth += 1) {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        chain.push({
          tag: node.tagName.toLowerCase(),
          cls: typeof node.className === 'string' ? node.className.slice(0, 60) : '',
          box: { left: round(box.left), right: round(box.right), width: round(box.width) },
          paddingInline: style.paddingInlineStart + '/' + style.paddingInlineEnd,
          direction: style.direction,
          justify: style.justifyContent,
        });
        node = node.parentElement;
      }
      const style = getComputedStyle(head);
      return {
        found: true,
        head: {
          paddingInlineStart: style.paddingInlineStart,
          paddingInlineEnd: style.paddingInlineEnd,
          direction: style.direction,
          justify: style.justifyContent,
        },
        matched: rules,
        chain,
      };
    })()`,
    );
    log('leg7-head-rules', report);
  }

  /**
   * Leg 10: the two answers that now name their span, asked on the phone.
   *
   * The budget answer and the closing answer carry a span in the same words as every other answer, and a unit test is not
   * the surface the merchant reads. This leg makes a budget through the budgets screen, then asks the two questions on
   * the ask screen and records what the phone said, with the span it named.
   */
  async function legSpanQuestions(cdp) {
    try {
      await evaluate(cdp, `location.hash = '#/budgets'; true`);
      await waitFor(cdp, HAS('[data-testid="budgets-screen"]'), 15000);
      // The budget on the book may be an older month's, and the ask reads the device's today: a December budget answers
      // «ما في ميزانية معرّفة» on 1 January. A budget for the device's own month is created on every run instead of
      // reusing whatever is there, so the span is only ever checked against a budget that covers today.
      let budgetPath = 'none';
      let budgetCreated = false;
      {
        // «إنشاء ميزانية جديدة» lives inside the manage panel, not on the budget screen itself: the manage button is
        // pressed first, and the create button is looked for after it.
        const press = async (selector) =>
          evaluate(
            cdp,
            `(() => {
            const button = document.querySelector('${selector}');
            if (button === null) return { clicked: false };
            button.click();
            return { clicked: true };
          })()`,
          );
        const manage = await press('[data-testid="budget-tool-manage"]');
        if (manage?.clicked === true) await sleep(800);
        const opened = await press('[data-testid="budget-create-new"]');
        const form =
          opened?.clicked === true ? await waitFor(cdp, HAS('[data-testid="budget-form"]'), 8000) : false;
        if (form === true) {
          // The template fills a month's lines in one press, so the leg does not have to type a budget by hand.
          await evaluate(
            cdp,
            `(() => {
            const button = document.querySelector('[data-testid="budget-apply-template"]');
            if (button === null) return { clicked: false };
            button.click();
            return { clicked: true };
          })()`,
          );
          await sleep(900);
          const submitted = await evaluate(
            cdp,
            `(() => {
            const form = document.querySelector('[data-testid="budget-form"]');
            if (form === null) return { error: 'no form' };
            const button = form.querySelector('button[type="submit"]');
            if (button === null) return { error: 'no submit' };
            button.click();
            return { clicked: true };
          })()`,
          );
          budgetPath = submitted?.clicked === true ? 'template' : 'no-submit';
          budgetCreated = (await waitFor(cdp, HAS('[data-testid="budget-hero-card"]'), 12000)) === true;
        } else {
          budgetPath = 'no-form';
        }
      }
      // The hero card renders whether or not a budget exists - its own words say «بدون ميزانية» and «المخطط 0» when
      // there is none - so «the hero is there» is not «the budget was made». If the plan is still zero, a line is added
      // through the quick-line form, which is how a budget gets a planned amount at all.
      const planOf = async () =>
        evaluate(
          cdp,
          `(() => {
          const hero = document.querySelector('[data-testid="budget-hero-card"]');
          const planned = document.querySelector('[data-testid="budget-planned"]');
          const text = hero === null ? '' : (hero.innerText || '').replace(/\\s+/g, ' ').trim();
          return { planned: planned === null ? null : (planned.innerText || '').trim(), none: text.includes('بدون ميزانية') };
        })()`,
        );
      let plan = await planOf();
      if (plan.planned === null || plan.planned === '0' || plan.none === true) {
        const addLine = await evaluate(
          cdp,
          `(() => {
          const button = document.querySelector('[data-testid="budget-add-line"]');
          if (button === null) return { clicked: false };
          button.click();
          return { clicked: true };
        })()`,
        );
        if (addLine?.clicked === true) {
          await waitFor(cdp, HAS('[data-testid="quick-line-form"]'), 8000);
          await evaluate(
            cdp,
            `(() => {
            const form = document.querySelector('[data-testid="quick-line-form"]');
            if (form === null) return { error: 'no form' };
            ${SET_VALUE}
            const category = form.querySelector('[data-testid="quick-line-category"]');
            const amount = form.querySelector('[data-testid="quick-line-amount"]');
            if (category !== null) setValue(category, 'بضاعة ومخزون');
            if (amount !== null) setValue(amount, '50000');
            const submit = form.querySelector('[data-testid="quick-line-submit"]');
            if (submit === null) return { error: 'no submit' };
            submit.click();
            return { clicked: true };
          })()`,
          );
          await sleep(1500);
          plan = await planOf();
        }
      }
      log('leg10-budget-plan', plan);
      budgetCreated = plan.planned !== null && plan.planned !== '0' && plan.none !== true;

      // What the budget screen says it now holds: the currency it is showing and the hero card's own figures. The ask
      // reads the book's display currency, so a budget made in another currency is invisible to it - and the leg must
      // say which currency it made it in rather than reporting a refusal with no reason.
      const budgetView = await evaluate(
        cdp,
        `(() => {
        const chip = document.querySelector('[data-testid="budgets-view-currency"]');
        const hero = document.querySelector('[data-testid="budget-hero-card"]');
        const period = document.querySelector('[data-testid="budgets-period-select"]');
        return {
          currency: chip === null ? null : (chip.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
          hero: hero === null ? null : (hero.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
          period: period === null ? null : (period.value ?? null),
        };
      })()`,
      );
      log('leg10-budget-view', budgetView);
      // When no budget could be made, record what the screen actually offers: a leg that only says «no-form» leaves the
      // next reader guessing which control was missing.
      const budgetControls = budgetCreated
        ? null
        : await evaluate(
            cdp,
            `(() => {
            const buttons = [...document.querySelectorAll('[data-testid="budgets-screen"] button')]
              .map((b) => (b.getAttribute('data-testid') ?? '') + ':' + (b.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 24))
              .filter((t) => t !== ':');
            return { buttons: buttons.slice(0, 14), period: document.querySelector('[data-testid="budgets-period-select"]')?.innerText ?? null };
          })()`,
          );
      log('leg10-budget-setup', { budgetCreated, budgetPath, budgetControls });

      await evaluate(cdp, `location.hash = '#/ask'; true`);
      await waitFor(cdp, HAS('[data-testid="ask-input"]'), 15000);
      await sleep(1000);
      // The same counting the direction leg uses: a second answer can honestly repeat the first one's words.
      const countAnswers = `document.querySelectorAll('.qy-bot__row--assistant').length`;
      const lastAnswer = `(() => {
        const rows = [...document.querySelectorAll('.qy-bot__row--assistant')];
        const last = rows.length === 0 ? null : rows[rows.length - 1];
        return last === null ? null : last.innerText.replace(/\\s+/g, ' ').trim().slice(0, 260);
      })()`;
      const ask = async (question) => {
        const before = await evaluate(cdp, countAnswers);
        await evaluate(
          cdp,
          `(() => {
          const input = document.querySelector('[data-testid="ask-input"]');
          if (input === null) return { error: 'no ask input' };
          ${SET_VALUE}
          setValue(input, ${JSON.stringify(question)});
          const send = document.querySelector('[data-testid="ask-send"]');
          if (send === null) return { error: 'no send button' };
          send.click();
          return { sent: true };
        })()`,
        );
        let grew = await waitFor(
          cdp,
          `(() => { const n = ${countAnswers}; return n > ${before} ? n : null; })()`,
          20000,
        );
        if (grew === null) {
          await sleep(1200);
          await evaluate(
            cdp,
            `(() => {
            const input = document.querySelector('[data-testid="ask-input"]');
            if (input === null) return { error: 'no ask input' };
            ${SET_VALUE}
            setValue(input, ${JSON.stringify(question)});
            const send = document.querySelector('[data-testid="ask-send"]');
            if (send === null) return { error: 'no send button' };
            send.click();
            return { sent: true };
          })()`,
          );
          grew = await waitFor(
            cdp,
            `(() => { const n = ${countAnswers}; return n > ${before} ? n : null; })()`,
            20000,
          );
        }
        if (grew === null) return { question, answered: false, answer: '' };
        return { question, answered: true, answer: (await evaluate(cdp, lastAnswer)) ?? '' };
      };

      const budgetAnswer = await ask('ميزانيتي هذا الشهر كيف وضعها');
      const closingAnswer = await ask('هل في عجز في الصندوق اليوم');
      log('leg10-budget-answer', budgetAnswer);
      log('leg10-closing-answer', closingAnswer);
      const summary = {
        budgetCreated,
        budgetPath,
        // The budget figure must name its span the way every other answer does. A refusal must not pass: its own
        // suggestion says «كم صرفت هذا الشهر», which is how a refusal was once counted as a span.
        budgetNamesSpan:
          !budgetAnswer.answer.includes('ما في ميزانية') &&
          /\d/.test(budgetAnswer.answer) &&
          (budgetAnswer.answer.includes('هذا الشهر') || budgetAnswer.answer.includes('الشهر الماضي')),
        // The closing figure must name the day it is about, so it cannot be read as another day's difference. A day with
        // no closing is answered in words saying so - and that is not a pass for a drawer figure standing in its place.
        closingNamesDay:
          (/(?:اليوم|أمس)\s+\d/.test(closingAnswer.answer) ||
            closingAnswer.answer.includes('ما في تقفيل') ||
            closingAnswer.answer.includes('ما في إغلاق')) &&
          !/^\s*في الصندوق/.test(closingAnswer.answer),
        budgetAnswer,
        closingAnswer,
      };
      log('leg10-spans', summary);
      return summary;
    } catch (error) {
      log('leg10-spans', { error: String(error).slice(0, 200) });
      return { error: String(error).slice(0, 200) };
    }
  }

  async function runLegs(cdp) {
    const voice = await legVoiceSentence(cdp);
    const panel = await legVoicePanel(cdp);
    const chat = await legChatSentence(cdp);
    const direction = await legDirection(cdp);
    const closing = await legClosing(cdp);
    const spans = await legSpanQuestions(cdp);
    const share = await legShare(cdp);
    const backup = await legAutoBackup(cdp);
    const header = await legHeaderGeometry(cdp);
    await legHeadRules(cdp);
    const summary = { voice, panel, chat, direction, closing, spans, share, backup, header };
    log('legs-summary', summary);
    return summary;
  }

  return { runLegs };
}

// When the site's message on an open article shows in this browser, and where (ADR 050 rules 5 and
// 6, docs/reference/content-model.md § The paywall setting). The server puts the message after the
// text, the same for everyone; this module moves it to the paragraph boundary about a third into the
// text and decides from a record in `localStorage` whether this reader sees it. Nothing of that
// record is sent or read by a server. Every word it shows is in the page; text goes in through
// `textContent` and no markup is made here.
//
//   - `closable`: a sheet from the bottom edge, a manual popover, so the browser draws the dark
//     behind it, takes no focus and keeps the place of the message in the order of the page. A
//     message that would take more than three quarters of the window stands in the text instead.
//   - `metered`: nothing until this browser has read the free articles of the month; then the text
//     after the boundary is taken away and the message stands there.
//
// On a page that marks a signup or a sign-in (`data-paywall-mark`) it only writes that down.
// The record is pure functions, tested without a browser; the rest is the flow
// `e2e/lib/paywall/message.ts`.
// Rejected: an IntersectionObserver on the boundary, which reports a tall paragraph when it enters
// and not when its end is read; a `dialog`; and keeping the text back, which is what closing the
// article is for.

const DAY = 24 * 60 * 60 * 1000;
const CLOSED_DAYS = 30;
const MARK_DAYS = 365;
/** How much of the window a sheet may take. */
const SHEET = 0.75;
/** The boundary counts as reached when it has come up to this share of the window. */
const REACHED = 0.7;
/** How long, in ms, the message waits for the page's fonts before it is measured without them. */
const FONTS = 3000;

/** @typedef {{ month: string, read: string[], closedAt: number, joined: number, paid: number }} PaywallRecord */

/** The calendar month of the reader's own clock. */
export const monthOf = (now) => {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** What the browser kept, or an empty record: anything unreadable counts as nothing kept. */
export function parseRecord(text, now) {
  let kept;
  try {
    kept = JSON.parse(text ?? '');
  } catch {
    // Nothing kept yet, or not ours.
  }
  const time = (value) => (typeof value === 'number' && value <= now ? value : 0);
  const month = monthOf(now);
  const same = kept?.month === month && Array.isArray(kept.read);
  return {
    month,
    read: same ? kept.read.filter((id) => typeof id === 'string').slice(0, 20) : [],
    closedAt: time(kept?.closedAt),
    joined: time(kept?.joined),
    paid: time(kept?.paid),
  };
}

const within = (since, days, now) => since > 0 && now - since < days * DAY;

/** Whether the marks of this browser keep the message away (rule 6). */
export function opened(record, { form, opens }, now) {
  const paid = within(record.paid, MARK_DAYS, now);
  if (form === 'metered' && opens === 'subscription') return paid;
  return paid || within(record.joined, MARK_DAYS, now);
}

/** Whether an article shows the message: at once at the limit, or when the reader gets there. */
export function shows(record, { form, opens, free, item }, now) {
  if (opened(record, { form, opens }, now)) return false;
  if (form === 'closable') return !within(record.closedAt, CLOSED_DAYS, now);
  return record.read.length >= free && !record.read.includes(item);
}

/** The record with this article among the ones read this month, never more than the free ones. */
export const withRead = (record, item, free) =>
  record.read.includes(item) || record.read.length >= free
    ? record
    : { ...record, read: [...record.read, item] };

/**
 * The record of a browser that signed up (`joined`) or signed in, as a reader who holds a paid tier
 * (`paid`) or none (`reader`); only the reader's own page takes `paid` back.
 */
export const withMark = (record, kind, now) => ({
  ...record,
  joined: now,
  paid: kind === 'paid' ? now : kind === 'reader' ? 0 : record.paid,
});

/**
 * The index of the paragraph after which the message stands: the first that ends a third of the
 * way in, with a paragraph before it where there are three and always one after it; -1 for a text
 * too short. Not after a line that announces what follows it.
 */
export function boundaryOf(texts) {
  if (texts.length < 2) return -1;
  const total = texts.reduce((sum, text) => sum + text.length, 0);
  let passed = 0;
  for (let i = 0; i < texts.length - 1; i++) {
    passed += texts[i].length;
    if (texts.length > 2 && i === 0) continue;
    if (passed >= total / 3 && !texts[i].trimEnd().endsWith(':')) return i;
  }
  return texts.at(-2).trimEnd().endsWith(':') ? -1 : texts.length - 2;
}

/** The record of one site, or null where the browser keeps nothing. */
function storeOf(key) {
  const read = () => parseRecord(localStorage.getItem(key), Date.now());
  try {
    // A browser may refuse the access itself, or only the writing.
    localStorage.setItem(`${key}:try`, '1');
    localStorage.removeItem(`${key}:try`);
    return {
      read,
      change(next) {
        try {
          localStorage.setItem(key, JSON.stringify(next(read())));
        } catch {
          // Full since: what could not be kept is as if it had not happened.
        }
      },
    };
  } catch {
    return null;
  }
}

function keepMark(mark) {
  storeOf(mark.dataset.key)?.change((record) =>
    withMark(record, mark.dataset.paywallMark, Date.now())
  );
}

/** Runs `start` once no consent banner waits for an answer. */
function afterConsent(start) {
  const banner = document.querySelector('.consent-banner');
  if (!banner || banner.hidden) return start();
  const watch = new MutationObserver(() => {
    if (!banner.hidden) return;
    watch.disconnect();
    start();
  });
  watch.observe(banner, { attributes: true, attributeFilter: ['hidden'] });
}

/**
 * Once the page has its stylesheet and its fonts. Safari runs a module before the stylesheet is
 * there, and a fallback font can make the message a line or two higher; measured then, a message
 * that fits as a sheet would stand in the text. A font that does not come holds nothing back: after
 * `FONTS` the page is measured as it stands.
 * Rejected: `document.fonts.ready` alone. In Safari it is fulfilled before a font has begun to load,
 * so the state is asked again each frame.
 */
async function drawn() {
  for (const link of document.querySelectorAll('head link[rel="stylesheet"]'))
    if (!link.sheet)
      await new Promise((done) => {
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
      });
  // A font starts to load when something is laid out in it.
  void document.body.offsetHeight;
  const until = performance.now() + FONTS;
  do await new Promise(requestAnimationFrame);
  while (document.fonts.status === 'loading' && performance.now() < until);
}

function message(band) {
  const main = band.parentElement;
  const wall = band.querySelector('.wall');
  const heading = wall.querySelector('h2');
  const text = wall.querySelector('.wall-text');
  const close = wall.querySelector('.wall-close');
  const form = wall.querySelector('form');
  const { paywall, item, key, opens, limitTitle, limitBody } = band.dataset;
  const setting = { form: paywall, opens, item, free: Number(band.dataset.free) };
  const paragraphs = [...main.querySelectorAll(':scope > .block.rich-text > p')].filter(
    (p) =>
      p.textContent.trim() && p.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING
  );
  const last = paragraphs[boundaryOf(paragraphs.map((p) => p.textContent.trim()))];
  const store = storeOf(key);
  // Too short, or a browser that keeps nothing: to `metered` every article is the first one.
  if (!last || (!store && paywall === 'metered')) return;

  const end = document.createComment('');
  band.after(end);
  let state = 'waiting';
  /** @type {Element[]} */
  let cut = [];

  const record = () => store?.read() ?? parseRecord(null, Date.now());
  const wanted = () => shows(record(), setting, Date.now());
  const reached = () => last.getBoundingClientRect().bottom < innerHeight * REACHED;

  /** The message as a part of the page at the boundary: the block there is cut in two. */
  function intoText() {
    const block = last.parentElement;
    if (wall.parentElement !== band) band.append(wall);
    if (last.nextSibling) {
      const rest = block.cloneNode(false);
      rest.removeAttribute('id');
      while (last.nextSibling) rest.append(last.nextSibling);
      if (rest.textContent.trim() || rest.children.length) block.after(rest);
    }
    block.after(band);
    band.dataset.on = '';
  }

  function away() {
    if (wall.hasAttribute('popover')) {
      if (wall.matches(':popover-open')) wall.hidePopover();
      wall.hidden = true;
    }
    delete band.dataset.on;
    state = 'done';
  }

  /** Reading goes on where it stopped, also for a keyboard and a screen reader. */
  function readOn() {
    const after = wall.parentElement === band ? last : wall;
    const next = after.nextElementSibling ?? band.nextElementSibling;
    if (!next) return;
    next.tabIndex = -1;
    next.focus({ preventScroll: true });
  }

  function closeIt() {
    if (state !== 'open') return;
    const inside = wall.contains(document.activeElement);
    store?.change((kept) => ({ ...kept, closedAt: Date.now() }));
    away();
    if (inside) readOn();
  }

  function asSheet() {
    const sheet = typeof wall.showPopover === 'function';
    if (sheet) {
      wall.setAttribute('popover', 'manual');
      last.after(wall);
      wall.showPopover();
    }
    if (!sheet || wall.offsetHeight > innerHeight * SHEET) {
      if (sheet) {
        wall.hidePopover();
        wall.removeAttribute('popover');
      }
      intoText();
      return false;
    }
    return true;
  }

  async function startClosable() {
    await drawn();
    close.hidden = false;
    close.addEventListener('click', closeIt);
    // Measured before anyone gets there, so a message in the text never pushes what is being read.
    wall.style.visibility = 'hidden';
    const fits = asSheet();
    if (fits) wall.hidePopover();
    wall.style.visibility = '';
    if (!fits) {
      state = 'open';
      return;
    }
    const from = scrollY;
    const arrive = () => {
      // The reader moves first: it never appears on load, nor where a reload put the page back.
      if (state !== 'waiting' || Math.abs(scrollY - from) < 40 || !reached()) return;
      removeEventListener('scroll', arrive);
      if (!wanted()) return away();
      state = 'open';
      if (!asSheet()) return;
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') return closeIt();
        // Who only scrolled has no focus yet, and Tab would start at the top of the page: away from
        // the message, which that closes. It starts in the message instead.
        if (event.key !== 'Tab' || event.shiftKey || state !== 'open') return;
        if (document.activeElement !== document.body || !wall.matches(':popover-open')) return;
        event.preventDefault();
        close.focus();
      });
      document.addEventListener('click', (event) => wall.contains(event.target) || closeIt());
      document.addEventListener('focusin', (event) => wall.contains(event.target) || closeIt());
      addEventListener('resize', () => {
        if (state !== 'open' || !wall.hasAttribute('popover')) return;
        if (wall.offsetHeight <= innerHeight * SHEET) return;
        wall.hidePopover();
        wall.removeAttribute('popover');
        intoText();
      });
    };
    addEventListener('scroll', arrive, { passive: true });
  }

  function stop() {
    heading.textContent = limitTitle;
    text.textContent = limitBody;
    intoText();
    band.dataset.dark = '';
    for (let next = band.nextSibling; next && next !== end; next = next.nextSibling)
      if (next instanceof Element) cut.push(next);
    for (const part of cut) part.classList.add('paywall-cut');
    state = 'stopped';
  }

  function goOn() {
    for (const part of cut) part.classList.remove('paywall-cut');
    cut = [];
    delete band.dataset.dark;
  }

  function startMetered() {
    if (wanted()) return stop();
    const count = () => {
      if (!reached()) return;
      removeEventListener('scroll', count);
      if (!opened(record(), setting, Date.now()))
        store.change((kept) => withRead(kept, item, setting.free));
    };
    addEventListener('scroll', count, { passive: true });
    count();
  }

  // Signed up or signed in elsewhere since: another tab, or the page this one comes back from.
  const again = () => {
    if (!opened(record(), setting, Date.now())) return;
    if (state === 'stopped') goOn();
    if (state === 'stopped' || state === 'open') away();
  };
  addEventListener('pageshow', (event) => event.persisted && again());
  addEventListener('storage', (event) => event.key === key && again());

  if (form) {
    wall.querySelector('.wall-go').hidden = true;
    form.hidden = false;
    signup(form, () => {
      store?.change((kept) => withMark(kept, 'joined', Date.now()));
      goOn();
      if (state === 'stopped') state = 'thanked';
      heading.textContent = form.dataset.thanksTitle;
      text.textContent = form.dataset.thanksBody;
      for (const part of wall.querySelectorAll('form, .wall-strip, .wall-others')) part.remove();
      heading.tabIndex = -1;
      heading.focus();
    });
  }
  if (!wanted() && paywall === 'closable') return;
  afterConsent(paywall === 'closable' ? startClosable : startMetered);
}

/** The signup in the message: a token when someone goes into the form, and an answer in place. */
function signup(form, done) {
  const status = form.querySelector('.wall-status');
  let pass;
  let sending = false;

  const prepare = () => {
    pass ??= (async () => {
      const answer = await fetch(form.action, { headers: { accept: 'application/json' } });
      if (!answer.ok) throw new Error(String(answer.status));
      const { startedToken, proof, version, wait } = await answer.json();
      const from = performance.now();
      // Only in a secure context; elsewhere the server takes the stricter route.
      const solved = crypto.subtle
        ? import('/_form/proof.js').then(({ solve }) => solve(proof)).catch(() => '')
        : Promise.resolve('');
      return { startedToken, version, solved, ready: from + wait + 100 };
    })();
    pass.catch(() => (pass = undefined));
    return pass;
  };
  form.addEventListener('focusin', () => void prepare().catch(() => {}));

  const say = (errors, message) => {
    for (const place of form.querySelectorAll('[data-error-for]')) {
      const found = errors.find((error) => error.field === place.dataset.errorFor);
      const field = form.elements.namedItem(place.dataset.errorFor);
      place.textContent = found?.message ?? '';
      place.hidden = !found;
      if (found) {
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-errormessage', place.id);
      } else field.removeAttribute('aria-invalid');
    }
    form.querySelector('[aria-invalid="true"]')?.focus();
    status.textContent = message ?? '';
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    sending = true;
    say([], form.dataset.sending);
    try {
      const { startedToken, version, solved, ready } = await prepare();
      const proof = await solved;
      // Sent sooner, the signup would be thanked and thrown away as a bot's.
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, ready - performance.now())));
      const data = new FormData(form);
      data.set('_started', startedToken);
      data.set('_proof', proof);
      data.set('_formVersion', version);
      data.set('_page', form.dataset.page ?? '');
      const answer = await fetch(form.action, { method: 'POST', body: data });
      const { thanks, errors = [], message } = await answer.json();
      // A proof counts once, whatever the answer was.
      pass = undefined;
      if (thanks) done();
      else say(errors, message ?? (errors.length ? '' : form.dataset.failed));
    } catch {
      pass = undefined;
      say([], form.dataset.failed);
    }
    sending = false;
  });
}

if (typeof document !== 'undefined') {
  for (const mark of document.querySelectorAll('[data-paywall-mark]')) keepMark(mark);
  const band = document.querySelector('[data-paywall]');
  if (band) message(band);
}

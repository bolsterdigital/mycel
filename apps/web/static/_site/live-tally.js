// The live tally of the announcement bar (ADR 045 rule 13). The page holds a count rounded down;
// this asks for the real one, rolls the wheels to it and says, one line at a time, what comes in:
// "Someone just signed". Without it the rounded count stands there, and that is the whole feature.
//
// Nothing in it is made up. The figure is never above the server's and never goes down. An act is
// shown a minute after it happened: longer than the time between two questions, so the script knows
// every act before its turn and shows them at their real pace. Whoever arrives from elsewhere sees
// the latest one again after eight seconds, once. A line is only said about acts that are together
// exactly what the count rose by; a refund, a withdrawal or more acts than the answer lists just
// roll the wheels.
//
// A line shows only where the bar keeps its height with it. The bar holds still while its link has
// the pointer or the focus, while the tab is hidden, once paused, and after ten minutes. With
// reduced motion the figure changes at once and nothing is said.
//
// An ES module in `static/`, under `script-src 'self'`: `textContent`, attributes and classes, no
// style attribute. Rejected: counting up from zero (a movement that means nothing), an open
// connection per visitor, a live region (it would talk through every page), and flaps that turn
// like a station's board (one turn per step, so a gift of fifty euros would rattle for seconds).

const DELAY = 60_000;
const ARRIVAL = 8_000;
const LINE = 6_000;
const LETTER = 26;
const LIFE = 600_000;
/** Two answers put one act within this of each other: ages are whole seconds, and answers travel. */
const SAME = 2_000;
const PAUSED = 'announcement-paused';

/**
 * An answer on this page's clock: the total, and the acts in it newest first with when each is
 * due. `read` is when the ages were counted. Money is in minor units.
 */
export function pulseOf(live, read) {
  return {
    total: live.raised ? live.raised.amount : live.participants,
    acts: live.recent.map(({ age, amount }) => {
      const at = read - age * 1000;
      return { at, due: at + DELAY, worth: amount ?? 1 };
    }),
  };
}

/** On arrival the latest act that is already in the count waits until `due`, to be shown again. */
export function holdLatest(pulse, now, due) {
  const latest = pulse.acts.find((act) => act.due <= now);
  if (latest) latest.due = due;
}

/**
 * What the bar may show at `now`: the total without the acts that are not due. `line` says how many
 * acts made the difference with `shown` and what they are worth, or is null when that is not known.
 * `told` is the moment up to which acts have had their turn.
 */
export function stepAt(pulse, now, shown, told) {
  const due = pulse.acts.filter((act) => act.due <= now);
  const total = pulse.acts.reduce(
    (sum, act) => (act.due <= now ? sum : sum - act.worth),
    pulse.total
  );
  const rise = total - shown;
  let [n, worth] = [0, 0];
  for (const act of due) {
    if (act.at <= told || worth >= rise) break;
    n += 1;
    worth += act.worth;
  }
  return {
    total: Math.max(total, shown),
    told: Math.max(told, ...due.map((act) => act.at + SAME)),
    line: rise > 0 && worth === rise ? { n, worth } : null,
  };
}

const STRIP = [...'01234567890123456789'].join('\n');

function start(bar) {
  const link = bar.querySelector('.sa-link');
  const device = bar.querySelector('.sa-device');
  const wheels = bar.querySelector('.sa-wheels');
  const spoken = device.querySelector('.site-hidden-word');
  const caption = device.querySelector('.sa-rest');
  const typed = device.querySelector('.sa-news-done');
  const rest = device.querySelector('.sa-news-todo');
  const button = bar.querySelector('.sa-pause');
  const lang = document.documentElement.lang || undefined;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let paused = false;
  try {
    paused = localStorage.getItem(PAUSED) === '1';
  } catch {
    // Storage is closed: the choice lasts as long as the page.
  }
  /** The first two digits and zeros, as the page says it; in minor units once the answer is money. */
  let shown = Number([...wheels.querySelectorAll('.sa-wheel')].map((w) => w.textContent).join(''));
  let currency = null;
  let pulse = null;
  let told = -Infinity;
  let askAt = 0;
  let asking = false;
  /** Until when a line or a roll has the bar for itself. */
  let busyUntil = 0;
  let timers = [];
  let clock = 0;
  const end = performance.now() + LIFE;

  // --- the figure

  const figure = (total) =>
    new Intl.NumberFormat(
      lang,
      currency ? { style: 'currency', currency, maximumFractionDigits: 0 } : {}
    ).formatToParts(currency ? Math.floor(total / 100) : total);

  /** The whole phrase, which a screen reader reads as part of the link. */
  const phrase = (total) => {
    const n = figure(total)
      .map((part) => part.value)
      .join('');
    spoken.textContent = bar.dataset.spoken.replace('{n}', n);
  };

  /** A wheel that rolled past nine stands on the second half of its strip: back, unseen. */
  const settle = (wheel) => {
    const at = Number(wheel.dataset.d);
    if (at < 10) return;
    wheel.dataset.snap = '';
    wheel.dataset.d = String(at - 10);
    wheel.getBoundingClientRect();
    delete wheel.dataset.snap;
  };

  const build = (digits) => {
    for (const old of wheels.querySelectorAll('.sa-wheel')) old.remove();
    const made = digits.map(({ digit, group }, i) => {
      const wheel = document.createElement('span');
      wheel.className = 'sa-wheel';
      wheel.dataset.d = digit;
      // The place from the right: the units start first.
      wheel.dataset.p = String(digits.length - 1 - i);
      if (group) wheel.dataset.group = '';
      const strip = document.createElement('span');
      strip.className = 'sa-strip';
      strip.textContent = STRIP;
      strip.addEventListener('transitionend', () => settle(wheel));
      wheel.append(strip);
      return wheel;
    });
    const unit = wheels.querySelector('.sa-unit');
    if (unit) unit.after(...made);
    else wheels.prepend(...made);
  };

  const show = (total) => {
    const parts = figure(total);
    const digits = parts
      .filter((part) => part.type === 'integer')
      .flatMap((part, nth) =>
        [...part.value].map((digit, i) => ({ digit, group: nth > 0 && i === 0 }))
      );
    const now = [...wheels.querySelectorAll('.sa-wheel')];
    if (now.length !== digits.length) build(digits);
    else
      digits.forEach(({ digit }, i) => {
        const wheel = now[i];
        settle(wheel);
        const [from, to] = [Number(wheel.dataset.d), Number(digit)];
        if (from === to) return;
        wheel.dataset.d = String(to > from ? to : to + 10);
        // No transition, so no end of one either.
        if (calm.matches) settle(wheel);
      });
    if (total === shown) return;
    shown = total;
    phrase(total);
    caption.textContent = bar.dataset.spoken.replace('{n}', '').trim();
  };

  // --- the line

  const quiet = () => {
    timers.forEach(clearTimeout);
    timers = [];
    delete device.dataset.news;
    typed.textContent = rest.textContent = '';
  };
  const later = (ms, run) => timers.push(setTimeout(run, ms));

  const sentence = ({ n, worth }) => {
    const amount =
      currency &&
      new Intl.NumberFormat(lang, {
        style: 'currency',
        currency,
        trailingZeroDisplay: 'stripIfInteger',
      }).format(worth / 100);
    return (n === 1 ? bar.dataset.single : bar.dataset.several)
      .replace('{n}', new Intl.NumberFormat(lang).format(n))
      .replace('{amount}', amount ?? '');
  };

  /** Types `text`, then runs `then`; without room for it, `then` at once. */
  const say = (text, then) => {
    quiet();
    const before = bar.getBoundingClientRect().height;
    rest.textContent = text;
    device.dataset.news = 'typing';
    if (bar.getBoundingClientRect().height > before + 0.5) {
      quiet();
      return then();
    }
    const letters = [...text];
    letters.forEach((_, i) =>
      later(LETTER * (i + 1), () => {
        typed.textContent = letters.slice(0, i + 1).join('');
        rest.textContent = letters.slice(i + 1).join('');
      })
    );
    const done = LETTER * letters.length;
    later(done, () => {
      device.dataset.news = 'typed';
      then();
    });
    later(done + LINE, () => (device.dataset.news = 'leaving'));
    later(done + LINE + 250, quiet);
    busyUntil = performance.now() + done + LINE + 1_000;
  };

  // --- the questions

  const stop = () => {
    clearInterval(clock);
    clock = 0;
    quiet();
  };

  const over = () => {
    stop();
    // A button that has nothing left to pause goes, but never from under someone's focus.
    if (document.activeElement !== button) button.hidden = true;
  };

  const first = (live, now) => {
    currency = live.raised?.currency ?? null;
    if (currency) shown *= 100;
    // From elsewhere, and not from another page of the site, which has shown it already.
    const inside = document.referrer && new URL(document.referrer).origin === location.origin;
    if (!inside && !calm.matches) holdLatest(pulse, now, now + ARRIVAL);
    const step = stepAt(pulse, now, shown, told);
    told = step.told;
    build(
      [...wheels.querySelectorAll('.sa-wheel')].map((wheel) => ({
        digit: wheel.textContent,
        group: 'group' in wheel.dataset,
      }))
    );
    wheels.getBoundingClientRect();
    show(step.total);
    // The figure is the real one from here on, so there is no "more than" beside it.
    if (wheels.querySelector('.sa-more')) {
      wheels.dataset.exact = '';
      phrase(shown);
    }
    button.hidden = false;
  };

  const ask = async () => {
    asking = true;
    try {
      const answer = await fetch(bar.dataset.live, { headers: { accept: 'application/json' } });
      if (!answer.ok) throw new Error(String(answer.status));
      const { live, next } = await answer.json();
      const now = performance.now();
      askAt = now + Math.max(15, next) * 1000;
      // Closed, or hidden since: what stands there stays, and nothing moves any more.
      if (!live) return over();
      const known = pulse;
      pulse = pulseOf(live, now - Number(answer.headers.get('age') ?? 0) * 1000);
      if (!known) first(live, now);
    } catch {
      askAt = performance.now() + 45_000;
    } finally {
      asking = false;
    }
  };

  const tick = () => {
    const now = performance.now();
    if (now >= end) return over();
    if (paused || document.hidden || link.matches(':hover, :focus-visible')) return;
    if (now >= askAt && !asking) void ask();
    if (!pulse || now < busyUntil) return;
    const step = stepAt(pulse, now, shown, told);
    told = step.told;
    if (step.total === shown) return;
    if (step.line && !calm.matches) say(sentence(step.line), () => show(step.total));
    else show(step.total);
  };

  const run = () => {
    if (clock || performance.now() >= end) return;
    clock = setInterval(tick, 1_000);
    tick();
  };

  const mark = () => button.toggleAttribute('data-paused', paused);
  button.addEventListener('click', () => {
    paused = !paused;
    mark();
    if (paused) quiet();
    try {
      if (paused) localStorage.setItem(PAUSED, '1');
      else localStorage.removeItem(PAUSED);
    } catch {
      // As above.
    }
    if (!paused) tick();
  });
  mark();
  // Paused on an earlier page: the rounded count stands, with the way back beside it.
  if (paused) button.hidden = false;
  // A page in the back-forward cache asks nothing, and goes on when it returns.
  addEventListener('pagehide', stop);
  addEventListener('pageshow', run);
  run();
}

if (typeof document !== 'undefined') {
  const bar = document.querySelector('.site-announcement[data-live]');
  if (bar) start(bar);
}

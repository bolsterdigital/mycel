// Asks before unsaved input is lost where the browser never does. Safari on an iPad or iPhone has
// `beforeunload` and does not send it (WebKit bug 219102), so a tap on the menu threw away what was
// typed. Whatever holds input keeps its one `beforeunload` listener and brings this along: the edit
// screen with the audio of an episode, the settings forms, an edition of the newsletter. When a link
// or a form is about to take the page away, this sends that same event first, and when one of them
// objects it opens the question of the shell (LeaveQuestion.svelte). Every other browser asks in its
// own words and is left alone. What does not start in the page cannot be held: Back, reloading,
// closing the tab.
// Rejected: asking whether the browser has the event (Safari says yes), a list here of the screens and
// what they hold, loading this with the shell (a page that holds nothing ships no script), and the
// Navigation API, which also sees Back and which iPadOS has only since 26.2.

/**
 * The browsers that stay silent. An iPad calls itself a Mac, but WebKit has this property only in what
 * it builds for iPadOS and iOS. Rejected: an Apple browser with touch points, because there are Macs
 * with a touch screen and Safari on a Mac asks by itself, and `navigator.standalone`, which Safari on
 * a Mac has as well.
 */
const silent = CSS.supports('-webkit-touch-callout', 'none');

const unsaved = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
/** Whether a link or a form with this target replaces the page; a frame or a new tab leaves it. */
const here = (target) => !target || target === '_self';

let agreed = false;

/** Puts the question before `event` takes the page away; `again` does the same once more after a yes. */
function ask(event, again) {
  if (event.defaultPrevented || agreed || !unsaved()) return;
  const question = document.getElementById('leave-question');
  question.returnValue = '';
  question.showModal();
  event.preventDefault();
  const answered = () => {
    if (question.returnValue !== 'leave') return;
    agreed = true;
    again();
    agreed = false;
  };
  question.addEventListener('close', answered, { once: true });
}

// On the window, so after every listener of the page: "Discard" has dropped the input by then, and
// what a script handles itself goes nowhere.
if (silent) {
  window.addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!link || !here(link.target) || link.hasAttribute('download')) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const [page, part] = link.href.split('#');
    const stays = part !== undefined && page === location.href.split('#')[0];
    if (!stays && /^https?:/.test(page)) ask(event, () => link.click());
  });
  window.addEventListener('submit', (event) => {
    const { target: form, submitter } = event;
    const says = (name) => submitter?.getAttribute(`form${name}`) ?? form.getAttribute(name);
    if (here(says('target')) && says('method') !== 'dialog')
      ask(event, () => form.requestSubmit(submitter));
  });
}

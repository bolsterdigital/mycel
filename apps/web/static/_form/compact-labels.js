// Labels inside the field, for the form in a campaign's action area only (MY-341): the server
// renders every label above its field and marks the text fields that may carry theirs inside with
// `data-compact-label` (`Form.svelte`, `labels="compact"`). This module measures each label at
// its resting size against the room its own control has, and only where it fits on one line gives
// the field the class `field-label-inside`. A label that does not fit (a long question, a long
// translation, a narrow card, 200% text) stays above, whole, and wraps there at word boundaries.
// So without this file, and until it has run, every label stands above its field (ADR 009).
//
// forms.css then does the rest: in an empty field the label rests on the line the visitor types
// on, and with focus, a value, autofill or a value the server filled in again it stands small
// above that line, in room the field always keeps. The label stays the same `<label for>`.
//
// A plain file in `static/` under `script-src 'self'`, classes only, no `style` attribute (CSP).
// Rejected: a limit on the number of characters (it knows neither font, text size nor column)
// and `placeholder` as the label (it is gone as soon as someone types).

const INSIDE = 'field-label-inside';
const MEASURE = 'field-label-measure';

/** Whether the label fits on one line between the paddings of its control; not while hidden. */
function fits(label, control) {
  const style = getComputedStyle(control);
  const room = control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const width = label.getBoundingClientRect().width;
  return width > 0 && Math.ceil(width) <= Math.floor(room);
}

/** Every field measured in the same state, all writes before all reads: one layout per round. */
function place(fields) {
  for (const { field } of fields) {
    field.classList.remove(INSIDE);
    field.classList.add(MEASURE);
  }
  const inside = fields.map(({ label, control }) => fits(label, control));
  fields.forEach(({ field }, i) => {
    field.classList.remove(MEASURE);
    field.classList.toggle(INSIDE, inside[i]);
  });
}

function enhance(form) {
  const fields = [...form.querySelectorAll('[data-compact-label]')].map((field) => ({
    field,
    label: field.querySelector('label'),
    control: field.querySelector('input, textarea'),
  }));
  if (!fields.length) return;
  // `:placeholder-shown` is how the stylesheet knows an empty field; a space shows nothing.
  for (const { control } of fields) control.placeholder = ' ';
  place(fields);
  // Again when a column, the text size or a condition changes the room, or a font arrives: in
  // the next frame, since placing a label resizes what is observed.
  let asked = 0;
  const again = () => {
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(() => place(fields));
  };
  const observer = new ResizeObserver(again);
  for (const { label, control } of fields) {
    observer.observe(label);
    observer.observe(control);
  }
  document.fonts.addEventListener('loadingdone', again);
}

for (const form of document.querySelectorAll('form.signup')) enhance(form);

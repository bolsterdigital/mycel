// Progressive enhancement for a field of a form that is open in the panel beside the list. Without
// it everything is there: the panel saves, closes and switches language, and its preview shows the
// field as it is stored. With it:
// - The preview follows what is typed. Its document is drawn by the server in the site's theme;
//   this only puts the words of the label, the help text and the options in it.
// - A language without a label says so the moment that changes.
// - The open row is in sight in the list, which a fresh page starts at its top.
// - Escape closes the panel, along the same button, so the server still asks about a draft.
// Rejected: a request for a new preview after each key, and drawing the field a second time here.
const editor = document.getElementById('field-editor');
const source = editor.dataset.sourceLanguage;
const frames = [...editor.querySelectorAll('[data-form-preview]')];

/** What a visitor reads in `lang`: the text, or the grey one it follows. */
const words = (name) => {
  const box = editor.elements.namedItem(name);
  return box?.value.trim() || box?.placeholder || '';
};

const followSource = () => {
  for (const box of editor.querySelectorAll('[data-copy] :is(input, textarea)')) {
    const [, prefix, lang] = /^(.+)\.([^.]+)$/.exec(box.name) ?? [];
    // A text that is empty on purpose has no grey text, and does not get one here.
    if (lang && lang !== source && box.hasAttribute('placeholder'))
      box.placeholder = editor.elements.namedItem(`${prefix}.${source}`)?.value ?? '';
  }
  for (const mark of editor.querySelectorAll('[data-missing]'))
    mark.hidden = !!editor.elements.namedItem(`label.${mark.dataset.missing}`)?.value.trim();
};

const paintOptions = (field, lang) => {
  const rows = editor.querySelectorAll('input[name="origin"]');
  const names = [...rows].map((_, i) => words(`option.${i}.${lang}`)).filter(Boolean);
  const select = field.querySelector('select');
  const first = field.querySelector(':scope > label:has(> span)');
  if (!rows.length || !names.length) return;
  if (select) select.replaceChildren(...['', ...names].map((name) => new Option(name)));
  else if (first) {
    const boxes = names.map((name) => {
      const box = first.cloneNode(true);
      box.querySelector('span').textContent = name;
      return box;
    });
    for (const old of field.querySelectorAll(':scope > label')) old.remove();
    field.append(...boxes);
  }
};

const paint = (frame) => {
  const field = frame.contentDocument?.querySelector('[data-form-field]');
  if (!field) return;
  const lang = frame.dataset.formPreview;
  const label = field.querySelector(':scope > :is(legend, label[for])');
  const name = words(`label.${lang}`);
  if (label && name) label.textContent = name;
  const text = words(`help.${lang}`);
  let help = field.querySelector(':scope > [id$="-help"]');
  if (!help && text && label) {
    help = frame.contentDocument.createElement('p');
    help.id = 'field-help';
    label.after(help);
  }
  if (help && text) help.textContent = text;
  else help?.remove();
  paintOptions(field, lang);
};

const follow = () => {
  followSource();
  frames.forEach(paint);
};
for (const frame of frames) frame.addEventListener('load', () => paint(frame));
editor.addEventListener('input', follow);
follow();

// Another language to read or write in changes nothing that could get lost (unsaved.js).
for (const type of ['input', 'change'])
  editor.querySelector('.text-language')?.addEventListener(type, (e) => e.stopPropagation());

// After the browser went to the label in the panel, which the address names.
const showRow = () =>
  document
    .querySelector('.ui-panel-list [aria-current="true"]')
    ?.closest('li')
    .scrollIntoView({ block: 'nearest' });
if (document.readyState === 'complete') showRow();
else addEventListener('load', showRow);

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (document.querySelector('dialog:modal, :popover-open, .ui-panel-list details[open]')) return;
  editor.querySelector('[name="leave"][value="close"]')?.click();
});

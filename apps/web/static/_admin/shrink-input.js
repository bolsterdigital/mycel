// The photo limit on a native file field: the shared FileDrop marks a field that takes
// images with `data-shrink-images`, and this replaces a chosen photo over the limit by its
// scaled-down copy (`shrink-image.js`) before the form posts it. A photo the browser cannot scale
// makes the field invalid with the limit in the shell's words, so the browser's own validation
// stops the post and says why. A post while photos are still being scaled waits for them. Without
// this script the field posts what was chosen and the server scales down.
// Rejected: an upload of its own from this field (the form's other fields, its action and its
// answer page stay the form's), and scaling on submit only (the refusal would come after the
// operator pressed the button, not when the photo was chosen).

import { shrink } from './shrink-image.js';

const pending = new WeakMap();

async function prepare(input) {
  input.setCustomValidity('');
  const chosen = [...(input.files ?? [])];
  const ready = [];
  // One at a time: two 50 MP photos decoded together would hold 400 MB.
  for (const file of chosen) ready.push(await shrink(file));
  if (input.files?.length !== chosen.length || [...input.files].some((f, i) => f !== chosen[i]))
    return; // Chosen again meanwhile; that choice has its own run.
  const refused = ready.findIndex((r) => !r.file);
  if (refused >= 0) {
    input.setCustomValidity(`${chosen[refused].name}: ${ready[refused].refused}`);
    input.reportValidity();
    return;
  }
  if (ready.every((r, i) => r.file === chosen[i])) return;
  const files = new DataTransfer();
  for (const r of ready) files.items.add(r.file);
  input.files = files.files;
}

for (const input of document.querySelectorAll('input[type="file"][data-shrink-images]')) {
  if (input.dataset.shrinkReady !== undefined) continue;
  input.dataset.shrinkReady = '';
  input.addEventListener('change', () => {
    const run = prepare(input);
    pending.set(input, run);
    void run.finally(() => {
      if (pending.get(input) === run) pending.delete(input);
    });
  });
  input.form?.addEventListener('submit', async (event) => {
    const running = pending.get(input);
    if (!running) return;
    event.preventDefault();
    await running;
    // Chosen again while waiting: that run's own submit is the operator's next press.
    if (pending.has(input)) return;
    input.form.requestSubmit(event.submitter);
  });
}

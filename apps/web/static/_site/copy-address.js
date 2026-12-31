// A button that copies an address the page shows in a read-only field: the reader's own podcast
// address on `/reader` (ADR 048). The server renders the field, which a reader can select and copy
// by hand, and beside it a hidden paragraph with the button (`data-copy` names the field). This
// module shows that paragraph where the browser can write to the clipboard, and says in its status
// that the copy was made. Without it, and in a browser without that permission, the field is all
// there is (ADR 009).
//
// An ES module in `static/`, under `script-src 'self'`: text through `textContent`, no style
// attribute. The address is a secret and goes to the clipboard only, on the reader's own press.
// Rejected: copying when the page loads (the browser refuses without a press, and nobody asked).

for (const row of document.querySelectorAll('[data-copy]')) {
  const field = document.getElementById(row.dataset.copy);
  const button = row.querySelector('button');
  const status = row.querySelector('[data-copied]');
  if (!field || !button || !status || !navigator.clipboard?.writeText) continue;
  row.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      status.textContent = status.dataset.copied;
    } catch {
      // Refused: the field has the address selected, ready for the reader's own copy.
      status.textContent = '';
      field.focus();
      field.select();
    }
  });
}

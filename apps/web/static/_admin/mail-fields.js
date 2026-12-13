// Enhance only the token lists. The mail editor stays server-rendered, and without the script
// every token is readable and can be copied into its field by hand.
for (const picker of document.querySelectorAll('[data-mail-field]')) {
  const input = document.getElementById(picker.dataset.mailField);
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) continue;
  for (const item of picker.querySelectorAll('li')) {
    const insert = item.querySelector('[data-mail-insert]');
    const button = insert?.querySelector('[data-mail-token]');
    if (!button) continue;
    button.addEventListener('click', () => {
      input.setRangeText(
        button.dataset.mailToken,
        input.selectionStart ?? 0,
        input.selectionEnd ?? 0,
        'end'
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    item.querySelector('[data-mail-code]').hidden = true;
    insert.hidden = false;
  }
}

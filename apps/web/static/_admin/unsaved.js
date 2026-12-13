// Progressive enhancement for SettingsSection (brief #81): once a field of a form marked
// `data-unsaved` changes, its "unsaved changes" note appears, and leaving the page asks first
// until that form is submitted. Without this script the form posts the same way and nothing is
// shown. Rejected: comparing every field with its initial value (a colour picked and picked back
// still counts as a change here, which errs on the side of asking) and a custom leave dialog
// (browsers only allow their own).
const changed = new Set();

for (const form of document.querySelectorAll('form[data-unsaved]')) {
  if (form.id === 'field-editor') {
    form.addEventListener('formdata', ({ formData }) => {
      const open = [...form.querySelectorAll('details[data-field-group][open]')];
      formData.set('groups', open.map((item) => item.dataset.fieldGroup).join(',') || 'none');
    });
  }
  const note = form.querySelector('[data-unsaved-note]');
  const mark = () => {
    changed.add(form);
    if (note) note.hidden = false;
  };
  if (form.dataset.dirty === 'true') mark();
  form.addEventListener('input', mark);
  form.addEventListener('change', mark);
  form.addEventListener('submit', () => changed.delete(form));
}

window.addEventListener('beforeunload', (event) => {
  if (changed.size > 0) event.preventDefault();
});

// Native settings navigation warns before revealing its links. With change tracking,
// ask only when necessary. Keep the original controls and version on a refused save.
const navigation = document.querySelector('[data-settings-navigation]');
const dialog = document.querySelector('#settings-leave');
if (navigation && dialog) {
  navigation.replaceWith(navigation.querySelector('nav'));
  const save = dialog.querySelector('[data-save]');
  let link;
  document.addEventListener('click', (event) => {
    const target = event.target.closest('main a[href]');
    if (
      !target ||
      !changed.size ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    link = target;
    save.disabled = changed.size !== 1;
    dialog.querySelector('[data-several]').hidden = !save.disabled;
    dialog.showModal();
  });
  dialog.querySelector('[data-stay]').onclick = () => dialog.close();
  dialog.querySelector('[data-discard]').onclick = () => {
    changed.clear();
    dialog.close();
    location.assign(link.href);
  };
  save.onclick = async () => {
    const [form] = changed;
    const submitter = form.querySelector('button[type="submit"]:not([formnovalidate])');
    if (!submitter || submitter.disabled || !form.reportValidity()) {
      dialog.close();
      form.reportValidity();
      return;
    }
    const error = document.querySelector('[data-save-error]');
    const buttons = dialog.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    dialog.oncancel = (event) => event.preventDefault();
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
        body: new FormData(form, submitter),
      });
      if (response.ok && (await response.json()).type === 'success') {
        changed.delete(form);
        location.assign(link.href);
        return;
      }
    } catch {
      // A network failure cannot establish whether the write reached the server.
    } finally {
      for (const button of buttons) button.disabled = false;
      dialog.oncancel = null;
      dialog.close();
    }
    error.setAttribute('role', 'alert');
    error.hidden = false;
    error.focus();
  };
}

// Selection is page-local. Native forms remain complete without this optional enhancement: the
// form for several rows stands under the list. With it the form is out of sight until a row is
// selected, and the box in the column heading selects every row on the page.
const form = document.querySelector('form[data-bulk-form]');
if (form && !form.dataset.enhanced) {
  form.dataset.enhanced = 'true';
  const boxes = (name) => [...document.querySelectorAll(`[form="${form.id}"][name=${name}]`)];
  const [all] = boxes('all');
  const rows = boxes('selected');
  const count = form.querySelector('[data-bulk-count]');
  const update = () => {
    const n = all.checked ? rows.length : rows.filter((r) => r.checked).length;
    count.textContent = count.dataset.template.replace('{n}', String(n));
    form.hidden = n === 0;
  };
  all.addEventListener('change', () => {
    rows.forEach((r) => {
      r.checked = all.checked;
    });
    update();
  });
  rows.forEach((r) =>
    r.addEventListener('change', () => {
      all.checked = false;
      update();
    })
  );
  update();
}

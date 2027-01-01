// Small pop-up forms: notes, adding a bathroom, and rating.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

function open(title, text, build) {
  return new Promise((resolve) => {
    const dialog = $('ask');
    let answer = null;
    const finish = (value) => { answer = value; dialog.close(); };
    const form = el('form', { method: 'dialog' });
    form.append(el('h2', { id: 'ask-title', textContent: title }), el('p', { textContent: text }));
    build(form, finish);
    const cancel = el('button', { type: 'button', className: 'plain', textContent: 'Cancel' });
    cancel.addEventListener('click', () => finish(null));
    form.append(cancel);
    dialog.replaceChildren(form);
    dialog.addEventListener('close', () => resolve(answer), { once: true });
    dialog.showModal();
  });
}

/** fields: [{ id, label, placeholder, value, max }]. Resolves to { id: text } or null. */
export const askText = (title, text, fields, button) =>
  open(title, text, (form, finish) => {
    for (const f of fields) {
      const input = el('input', { id: `ask-${f.id}`, value: f.value ?? '', placeholder: f.placeholder ?? '', maxLength: f.max, autocomplete: 'off' });
      form.append(el('label', { htmlFor: input.id, textContent: f.label }), input);
    }
    form.append(el('button', { className: 'go', textContent: button }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(Object.fromEntries(fields.map((f) => [f.id, $(`ask-${f.id}`).value.trim()])));
    });
  });

const WORDS = ['Avoid it', 'Pretty bad', 'Okay', 'Clean', 'Spotless'];

/** Resolves to 1-5, or null. */
export const askStars = (title, text, current) =>
  open(title, text, (form, finish) => {
    const row = el('div', { className: 'stars' });
    WORDS.forEach((word, i) => {
      const b = el('button', { type: 'button', ariaLabel: `${i + 1} of 5, ${word}` });
      b.innerHTML = '<svg aria-hidden="true"><use href="#i-star"/></svg>';
      b.classList.toggle('on', i < current);
      b.style.setProperty('--d', `${i * 45}ms`);
      b.addEventListener('click', () => {
        [...row.children].forEach((x, j) => x.classList.toggle('on', j <= i));
        row.classList.add('picked');
        setTimeout(() => finish(i + 1), 420);
      }, { once: true });
      row.append(b);
    });
    form.append(row, el('p', { className: 'ends' }, el('span', { textContent: WORDS[0] }), el('span', { textContent: WORDS[4] })));
  });

let timer;
/** A short message at the bottom, with an optional Undo. */
export function toast(text, undo) {
  const box = $('toast');
  box.replaceChildren(el('span', { textContent: text }));
  if (undo) {
    const b = el('button', { textContent: 'Undo' });
    b.addEventListener('click', () => { box.hidden = true; undo(); });
    box.append(b);
  }
  box.hidden = true;
  box.hidePopover?.();
  box.showPopover?.(); // above any open window
  box.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { box.hidden = true; }, 6000);
}

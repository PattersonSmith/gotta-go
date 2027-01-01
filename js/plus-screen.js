// The Plus screen: what you get and how to join, or the members' page.
import { askText, toast } from './dialogs.js';
import { CHOICES, swatch } from './looks.js';
import { PRICE, showCode } from './plus.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (text, className, run) => {
  const b = el('button', className, text);
  b.addEventListener('click', () => run(b));
  return b;
};

const PERKS = [
  ['Best rated near you', 'The cleanest bathrooms around, scored by people who used them.'],
  ['Official restrooms', 'Nearly 2,000 from government lists: New York City, and highway rest stops across the US. More places to come.'],
  ['Secret spots', 'Hidden bathrooms shared by members and checked before they appear. This grows as people join.'],
  ['Trip planner', "Save where you're headed and see the closest bathrooms before you go."],
  ['Make it yours', 'New colors, mascots, arrows and confetti.'],
];
const NOT_READY = "Plus isn't for sale yet. Check back soon.";

export function createPlusScreen({ plus, looks, trips, imperial, demo, onChange, onBest, onAddStop }) {
  const dialog = document.getElementById('plus');

  async function go(b, work) {
    const label = b.textContent;
    b.disabled = true;
    b.textContent = 'One moment…';
    try {
      const url = await work();
      if (url) { location.href = url; return; }
      onChange();
      draw();
    } catch (e) {
      if (e.reason === 'already_member') { await plus.refresh().catch(() => {}); onChange(); return draw(); }
      toast(e.reason === 'not_ready' ? NOT_READY : "That didn't go through. Check your connection and try again.");
      b.disabled = false;
      b.textContent = label;
    }
  }

  async function enterCode() {
    const a = await askText('Enter your Plus code', "It's on the Plus page of the phone you joined with.", [{ id: 'code', label: 'Code', placeholder: 'ABCD-EFGH-JKLM-NPQR', max: 24 }], 'Unlock Plus');
    if (!a?.code) return;
    try {
      if (!(await plus.use(a.code))) return toast("That code isn't an active membership. Check it and try again.");
      toast('Welcome to Plus');
      onChange();
      draw();
    } catch { toast("Couldn't check the code. Check your connection and try again."); }
  }

  function joinPage() {
    const list = el('ul', 'perks');
    for (const [title, text] of PERKS) {
      const li = el('li');
      li.append(el('b', '', title), el('span', '', text));
      list.append(li);
    }
    return [
      el('h2', '', 'Gotta Go Plus'), list,
      button(demo ? 'Try Plus in this preview' : `Join for ${PRICE} a month`, 'go', (b) => go(b, () => plus.buy())),
      el('p', 'terms', demo ? `In the real app this costs ${PRICE} a month. Nothing is charged here.` : `${PRICE} is charged every month until you cancel. Cancel any time from this page and keep Plus until the month ends.`),
      button('I have a code', 'plain', enterCode),
    ];
  }

  function picker(kind, title) {
    const box = el('fieldset', 'picker');
    box.append(el('legend', '', title));
    const row = el('div');
    for (const name of CHOICES[kind]) {
      const b = button(name, '', () => { looks.set(kind, name); onChange(); draw(); });
      b.setAttribute('aria-pressed', looks.get(kind) === name);
      if (kind === 'theme') {
        const dots = el('i');
        dots.style.background = `linear-gradient(90deg, ${swatch(name).map((c, i) => `${c} ${i * 33.4}% ${(i + 1) * 33.4}%`).join(', ')})`;
        b.prepend(dots);
      }
      row.append(b);
    }
    box.append(row);
    return box;
  }

  function planner() {
    const box = el('section');
    box.append(el('h3', '', 'Trip planner'));
    if (!trips.stops.length) box.append(el('p', '', "Add places you'll be later to see the closest bathrooms now."));
    for (const stop of trips.stops) {
      const item = el('div', 'stop');
      const found = el('div', 'found');
      const look = button('See bathrooms', 'small', async (b) => {
        b.disabled = true;
        found.replaceChildren(el('p', '', 'Looking…'));
        try {
          const near = await trips.near(stop);
          found.replaceChildren(...(near.length ? near.map((p) => {
            const row = el(demo ? 'div' : 'a', 'place');
            if (!demo) Object.assign(row, { href: `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`, target: '_blank', rel: 'noopener' });
            row.append(el('b', '', p.name), el('span', '', trips.text(p, imperial)));
            return row;
          }) : [el('p', '', 'Nothing is on the map near there.')]));
        } catch { found.replaceChildren(el('p', '', "Couldn't look that up. Check your connection and try again.")); }
        b.disabled = false;
      });
      const head = el('div', 'stop-head');
      head.append(el('b', '', stop.name), look, button('Remove', 'small', () => { trips.remove(stop.id); draw(); }));
      item.append(head, found);
      box.append(item);
    }
    box.append(button('Add a stop', 'plain', () => { if (onAddStop()) dialog.close(); }));
    return box;
  }

  function memberPage() {
    const nodes = [
      el('h2', '', "You're in Plus"),
      button('Best rated near me', 'go', () => { dialog.close(); onBest(); }),
      planner(), picker('theme', 'Colors'), picker('mascot', 'Mascot'), picker('arrow', 'Arrow'), picker('confetti', 'Confetti'),
    ];
    const account = el('section');
    account.append(el('h3', '', 'Your membership'));
    if (demo) account.append(el('p', '', 'This is a preview, so there is no real membership.'));
    else {
      account.append(el('p', '', "This code is your membership. Save it somewhere safe: you'll need it on a new phone. Don't share it."), el('output', 'code', showCode(plus.code)),
        button('Copy code', 'small', async () => {
          try { await navigator.clipboard.writeText(showCode(plus.code)); toast('Code copied'); } catch { toast('Press and hold the code to copy it'); }
        }));
      if (plus.status === 'tester') account.append(el('p', '', 'Free tester membership. You are never charged.'));
      else {
        if (plus.status === 'past_due') account.append(el('p', '', "Your last payment didn't go through. Update your card to keep Plus."));
        account.append(button('Manage or cancel', 'plain', (b) => go(b, () => plus.manage())));
      }
    }
    return [...nodes, account];
  }

  function draw() {
    const top = dialog.scrollTop;
    const close = el('button', 'round');
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = '<svg><use href="#i-close"/></svg>';
    close.addEventListener('click', () => dialog.close());
    const page = el('div', 'page');
    page.append(close, ...(plus.member ? memberPage() : joinPage()));
    dialog.replaceChildren(page);
    dialog.scrollTop = top;
  }

  return { open() { draw(); if (!dialog.open) dialog.showModal(); dialog.scrollTop = 0; }, redraw() { if (dialog.open) draw(); } };
}

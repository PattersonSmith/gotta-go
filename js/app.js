import { distance, formatDistance, walkMinutes } from './geo.js';
import { fetchPlaces, FILTERS, rank, trim } from './places.js';
import { createMap, icon } from './map.js';
import { createGuide } from './guide.js';
import { askStars, askText, toast } from './dialogs.js';
import { createStore } from './store.js';
import { createRatings } from './ratings.js';
import { ratingsDb } from './config.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const imperial = /^en-(US|LR)$|^my/.test(navigator.language);
const isDemo = 'demo' in document.documentElement.dataset || new URLSearchParams(location.search).has('demo');
const demo = isDemo ? (await import('./demo.js')).createDemo() : null;

const MAX_ROWS = 100;
const HOME_AFTER = 5 * 60 * 1000; // away this long counts as opening the app again
const REFRESH_AFTER = 400; // metres walked before searching again

const state = { pos: null, center: null, places: [], filters: {}, chosen: null, search: 0, drawnAt: null, basic: null, urgent: false };
let map = null;
let watch = null;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// The sample neighborhood forgets everything when it closes.
const scratch = {};
const storage = demo
  ? { getItem: (k) => scratch[k] ?? null, setItem: (k, v) => { scratch[k] = v; } }
  : { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) };
const store = createStore(storage);
const ratings = demo ? demo.ratings : createRatings(ratingsDb, { storage });
const skipped = new Set(); // places passed over in this emergency

const guide = createGuide({
  imperial, demo,
  onClose: () => { skipped.clear(); render(true); },
  onNext: (place) => { skipped.add(place.id); emergency(); },
});

// --- Sheet ---

function setPeek() {
  if (body.hasAttribute('data-open')) return; // measured again when it closes
  const list = $('list');
  const rows = list.firstElementChild ? 76 : 0;
  const top = list.offsetTop || 0;
  // On small phones drop the list's first row, then the filters, to leave room for the map.
  const peek = [top + rows, top, $('filters').offsetTop + 6].find((h) => h <= innerHeight * 0.68) ?? innerHeight * 0.68;
  document.documentElement.style.setProperty('--peek', `${Math.round(peek)}px`);
}
function setOpen(open) {
  body.toggleAttribute('data-open', open);
  $('grip').setAttribute('aria-expanded', open);
  $('grip').setAttribute('aria-label', open ? 'Show the map' : 'Show the full list');
  if (!open) {
    $('list').scrollTop = 0;
    setPeek();
  }
}

function enableDrag() {
  const sheet = $('sheet');
  let start = null;
  let moved = false;
  sheet.addEventListener('pointerdown', (e) => {
    moved = false;
    if (matchMedia('(min-width: 760px)').matches || e.target.closest('#filters')) return;
    if (body.hasAttribute('data-open') && e.target.closest('#list')) return;
    start = e.clientY;
  });
  addEventListener('pointermove', (e) => {
    if (start === null) return;
    const by = e.clientY - start;
    if (!moved && Math.abs(by) < 8) return;
    moved = true;
    sheet.classList.add('dragging');
    sheet.style.setProperty('--drag', `${by}px`);
  });
  const end = (e) => {
    if (start === null) return;
    const by = e.clientY - start;
    start = null;
    sheet.classList.remove('dragging');
    sheet.style.removeProperty('--drag');
    if (moved && e.type === 'pointerup' && Math.abs(by) > 50) setOpen(by < 0);
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  // A drag that ends on a button shouldn't also press it.
  sheet.addEventListener('click', (e) => {
    if (moved && e.detail) { e.stopPropagation(); e.preventDefault(); }
    moved = false;
  }, true);
  $('grip').addEventListener('click', () => setOpen(!body.hasAttribute('data-open')));
}

// --- Messages (searching, errors, nothing found) ---

function message(title, text, action) {
  const box = el('div', 'message');
  const mascot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mascot.setAttribute('class', `mascot${action ? '' : ' run'}`);
  mascot.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#mascot');
  mascot.append(use);
  box.append(mascot, el('h2', '', title), el('p', '', text));
  if (action) {
    const b = el('button', 'go', action.label);
    b.addEventListener('click', action.run);
    box.append(b);
  }
  $('hero').replaceChildren(box);
  $('hero').dataset.id = '';
}

function fullMessage(...args) {
  setOpen(false);
  $('filters').hidden = true;
  $('list').replaceChildren();
  message(...args);
  setPeek();
}

// --- Results ---

function facts(p) {
  const list = [];
  const missing = [];
  const add = (value, yes, no, unknown) => {
    if (value === null) missing.push(unknown);
    else list.push([value ? yes : no, value ? '' : 'no']);
  };
  add(p.open, 'Open now', 'Closed now', 'hours');
  add(p.free, 'Free', 'Costs money', 'price');
  add(p.wheelchair, 'Wheelchair accessible', 'Not wheelchair accessible', 'wheelchair access');
  if (p.changing) list.push(['Baby changing', '']);
  const shared = ratings.get(p.id);
  if (shared) list.unshift([`${shared.average.toFixed(1)} of 5 clean (${shared.count})`, '']);
  else if (p.myStars) list.unshift([`You rated it ${p.myStars} of 5 clean`, '']);
  if (p.mine) return list;
  // Price of a café's restroom is covered by "may need to buy something".
  const shown = p.terms ? missing.filter((m) => m !== 'price') : missing;
  if (shown.length) list.push([`Not listed: ${shown.join(', ')}`, 'unknown']);
  return list;
}

const kindText = (p) =>
  p.terms ? `${p.label}. ${p.terms}` : p.label;

/** Star, note, rate and hide, under the main button. */
function tools(p) {
  const box = el('div', 'tools');
  const add = (id, label, run, on) => {
    const b = el('button', on ? 'on' : '');
    b.append(icon(id), el('span', '', label));
    if (on !== undefined) b.setAttribute('aria-pressed', on);
    b.addEventListener('click', run);
    box.append(b);
  };
  const keep = (patch) => {
    if (!store.set(p, patch)) toast("Your phone isn't letting this app save. It'll be forgotten when you close it.");
    render(true);
  };
  add('star', 'Favorite', () => keep({ favorite: !p.favorite }), p.favorite);
  add('note', p.myNote ? 'Edit note' : 'Note', async () => {
    const a = await askText('Your note', 'Door codes, where the key is, anything you want to remember. Only on this phone.', [{ id: 'note', label: 'Note', placeholder: 'Code is 1234', value: p.myNote, max: 140 }], 'Save note');
    if (a) keep({ note: a.note });
  });
  add('clean', 'Rate', () => rate(p, keep));
  if (p.mine) add('trash', 'Delete', () => { state.chosen = null; keep({ hidden: true }); toast(`Deleted ${p.name}`, () => keep({ hidden: false })); });
  else add('hide', 'Hide', () => { state.chosen = null; keep({ hidden: true }); toast(`Hidden: ${p.name}`, () => keep({ hidden: false })); });
  return box;
}

async function rate(p, keep) {
  const shared = ratings.enabled && ratings.shareable(p.id);
  const stars = await askStars('How clean is it?', shared ? 'Everyone using the app sees the average.' : 'Saved on this phone. Only you can see it.', p.myStars);
  if (!stars) return;
  keep({ stars });
  if (!shared) return toast('Rating saved on your phone');
  try {
    await ratings.rate(p.id, stars);
    toast('Thanks, your rating is shared');
  } catch {
    toast("Saved on your phone, but it couldn't be shared. Rate it again later.");
  }
  render(true);
}

function heroCard(p, isNearest) {
  const card = el('div', 'card');
  const top = el('div', 'top');
  const title = el('div');
  title.append(el('h2', '', p.name));
  if (p.name !== p.label || p.kind === 'likely') title.append(el('p', 'kind', kindText(p)));
  const time = el('p', 'time');
  time.append(el('strong', '', String(walkMinutes(p.meters))), el('span', '', 'min walk'), el('span', '', formatDistance(p.meters, imperial)));
  top.append(title, time);
  const line = el('p', 'facts');
  for (const [text, cls] of facts(p)) line.append(el('span', cls, text));
  const go = el('button', 'go', 'Take me there');
  go.addEventListener('click', () => guide.start(p, state.pos));
  card.append(top, line);
  if (p.myNote) card.append(el('p', 'mine', p.myNote));
  card.append(go, tools(p));
  if (!isNearest) {
    const back = el('button', 'back', 'Back to the nearest');
    back.addEventListener('click', () => choose(null));
    card.append(back);
  }
  if ($('hero').dataset.id !== p.id) card.classList.add('fresh');
  $('hero').replaceChildren(card);
  $('hero').dataset.id = p.id;
}

function row(p) {
  const b = el('button', `row ${p.kind}`);
  const badge = el('span', 'badge');
  badge.append(icon(p.type));
  const text = el('span');
  const shared = ratings.get(p.id);
  const notes = [p.name === p.label ? null : p.label, p.open === false ? 'closed now' : p.open ? 'open now' : null, p.free ? 'free' : p.free === false ? 'costs money' : null, shared ? `${shared.average.toFixed(1)} clean` : null];
  const note = notes.filter(Boolean).join(', ') || 'Hours not listed';
  const title = el('b', '', p.name);
  if (p.favorite) { b.classList.add('favorite'); title.prepend(icon('star')); }
  text.append(title, el('small', '', note[0].toUpperCase() + note.slice(1)));
  const far = el('span', 'far', `${walkMinutes(p.meters)} min`);
  far.append(el('small', '', formatDistance(p.meters, imperial)));
  b.append(badge, text, far);
  b.addEventListener('click', () => { setOpen(false); choose(p.id); });
  return b;
}

function credit() {
  const p = el('p', 'credit');
  const hidden = store.hiddenCount();
  if (hidden) {
    const b = el('button', '', `Show ${hidden} hidden`);
    b.addEventListener('click', () => { store.unhideAll(); $('toast').hidden = true; render(true); });
    p.append(b, el('br'));
  }
  if (demo) p.append('Sample neighborhood with made-up places.');
  else {
    const a = el('a', '', 'OpenStreetMap');
    a.href = 'https://www.openstreetmap.org/copyright';
    p.append('Places come from ', a, ' contributors. Some will be missing or out of date.');
  }
  return p;
}

const visible = () => store.apply(state.places, state.pos);

function current() {
  const { match, unsure } = rank(visible(), state.pos, state.filters, new Date());
  const all = [...match, ...unsure];
  return { match, unsure, nearest: all[0], chosen: all.find((p) => p.id === state.chosen) ?? all[0] };
}

// Redrawing swaps the buttons, so a tap in progress would be lost. Wait until the finger lifts.
let pressing = false;
let queued = false;
const lift = () => setTimeout(() => {
  pressing = false;
  if (queued) { queued = false; render(true); }
}, 80);
addEventListener('pointerdown', () => { pressing = true; }, true);
addEventListener('pointerup', lift, true);
addEventListener('pointercancel', lift, true);
addEventListener('click', () => { pressing = false; }, true);

/** Redraw the results. Skipped for tiny movements unless forced, so the list doesn't jitter. */
function render(force) {
  if (pressing) { queued ||= force; return; }
  if (body.dataset.view !== 'results' || guide.active) return;
  if (!force && state.drawnAt && distance(state.drawnAt, state.pos) < 10) return;
  state.drawnAt = state.pos;
  const { match, unsure, nearest, chosen } = current();
  $('filters').hidden = false;
  const list = $('list');
  if (!chosen) {
    message('Nothing matches', state.filters.favorite ? 'Tap Favorite on a bathroom to keep it here.' : 'No bathroom around here fits those filters.', {
      label: 'Clear filters',
      run: () => { state.filters = {}; drawFilters(); render(true); map?.frame(state.pos, current().match.slice(0, 3)); },
    });
    list.replaceChildren(credit());
  } else {
    heroCard(chosen, chosen === nearest);
    const nodes = trim(match, MAX_ROWS).map(row);
    if (unsure.length) {
      nodes.push(el('h3', '', 'Not confirmed'), el('p', '', "These might fit your filters, but the map doesn't say."), ...trim(unsure, MAX_ROWS).map(row));
    }
    if (state.basic) {
      const note = el('p', 'basic');
      if (state.basic === 'waiting') note.textContent = 'Still checking hours and prices…';
      else {
        const again = el('button', '', 'Try again');
        again.addEventListener('click', () => { state.basic = 'waiting'; render(true); search(true); });
        note.append("Couldn't check hours, prices or access. ", again);
      }
      nodes.unshift(note);
    }
    list.replaceChildren(...nodes, credit());
  }
  map?.show([...trim(match, MAX_ROWS), ...trim(unsure, MAX_ROWS)], chosen?.id);
  setPeek();
}

function choose(id) {
  state.chosen = id;
  render(true);
  const { chosen } = current();
  if (chosen) map?.frame(state.pos, [chosen]);
}

function drawFilters() {
  $('filters').replaceChildren(...FILTERS.map(({ id, label }) => {
    const b = el('button', '', label);
    b.setAttribute('aria-pressed', Boolean(state.filters[id]));
    b.addEventListener('click', () => {
      state.filters[id] = !state.filters[id];
      b.setAttribute('aria-pressed', state.filters[id]);
      state.chosen = null;
      render(true);
      const { chosen } = current();
      if (chosen) map?.frame(state.pos, [chosen]);
    });
    return b;
  }));
}

// --- Finding you and searching ---

async function search(quiet) {
  const id = ++state.search;
  const from = state.pos;
  state.center = from;
  let framed = quiet;
  if (!quiet) {
    state.basic = null;
    body.dataset.view = 'searching';
    fullMessage('Looking around you', 'Hang in there.');
  }
  /** status: null when details are in, 'waiting' or 'failed' when they aren't. */
  const take = (places, status) => {
    if (id !== state.search) return;
    state.places = places;
    state.basic = status;
    showResults(!framed);
    framed = true;
  };
  try {
    const { places, detailed } = await (demo ? demo.fetchPlaces() : fetchPlaces(from, {
      // When refreshing while you walk, keep the details already on screen until new ones arrive.
      onBasic: (basic) => { if (!quiet || state.basic) take(basic, 'waiting'); },
    }));
    if (id !== state.search) return;
    if (!detailed && quiet && !state.basic) return;
    if (places.length || (!quiet && store.apply([], from).length)) return take(places, detailed ? null : 'failed');
    if (quiet) return;
    state.urgent = false;
    body.dataset.view = 'error';
    fullMessage('No bathrooms on the map here', 'Nothing is listed for miles around. You can add ones you know with the plus button.', { label: 'Search again', run: () => search() });
  } catch {
    if (id !== state.search || quiet) return;
    if (store.apply([], from).length) return take([], 'failed');
    state.urgent = false;
    body.dataset.view = 'error';
    fullMessage("The search didn't go through", 'You may be offline, or the map search may be busy. Give it a moment.', { label: 'Try again', run: () => search() });
  }
}

function showResults(frame) {
  if (body.dataset.view === 'placing') return; // they're adding a bathroom; it'll show when they're done
  body.dataset.view = 'results';
  render(true);
  if (frame) map?.frame(state.pos, current().match.slice(0, 3));
  if (state.urgent) { state.urgent = false; emergency(); }
  // Ratings arrive a moment later; the app works the same without them.
  ratings.load(rank(visible(), state.pos, {}, new Date()).match).then((fresh) => fresh && render(true)).catch(() => {});
}

// --- Emergency: skip everything and go ---

function emergency() {
  if (body.dataset.view !== 'results') {
    state.urgent = true;
    if (!demo) guide.prepare();
    if (body.dataset.view !== 'searching') state.pos ? search() : start();
    return;
  }
  // Filters don't count here; known-closed places come last.
  const left = rank(visible(), state.pos, {}, new Date()).match.filter((p) => !skipped.has(p.id));
  if (left.length) guide.start(left[0], state.pos, { emergency: true, hasNext: left.length > 1 });
}

// --- Adding a bathroom you know ---

function placing() {
  setOpen(false);
  $('filters').hidden = true;
  $('list').replaceChildren();
  body.dataset.view = 'placing';
  const box = el('div', 'message');
  const yes = el('button', 'go', 'This is the spot');
  const no = el('button', 'plain', 'Cancel');
  const back = () => { if (visible().length) { body.dataset.view = 'results'; render(true); } else search(); };
  no.addEventListener('click', back);
  yes.addEventListener('click', async () => {
    const r = $('radar').getBoundingClientRect(); // a point at the middle of the visible map, where the pin's tip is
    const spot = map.under(r.left, r.top);
    const a = await askText('Add a bathroom', 'Saved on this phone.', [
      { id: 'name', label: 'Name', placeholder: 'Library, second floor', max: 60 },
      { id: 'note', label: 'Note or door code (optional)', placeholder: 'Ask for the key', max: 140 },
    ], 'Add bathroom');
    if (!a) return;
    const { place, saved } = store.add(spot, a.name, a.note);
    state.filters = {};
    drawFilters();
    body.dataset.view = 'results';
    choose(place.id);
    toast(saved ? `Added ${place.name}` : "Added, but your phone isn't letting this app save it for next time.");
  });
  box.append(el('h2', '', 'Where is it?'), el('p', '', 'Move the map until the pin is on the bathroom.'), yes, no);
  $('hero').replaceChildren(box);
  $('hero').dataset.id = '';
  setPeek();
  map.recenter(state.pos);
}

function onPosition(p) {
  const first = !state.pos;
  state.pos = p;
  if (first) {
    if (map) map.move(p);
    else try {
      map = createMap(p, { geojson: demo?.geojson, onPick: choose });
    } catch (e) {
      console.warn('Map unavailable, showing the list only', e);
    }
    search();
    return;
  }
  map?.move(p);
  if (guide.active) guide.move(p);
  else if (body.dataset.view === 'results') {
    render(false);
    if (!demo && !state.basic && distance(state.center, p) > REFRESH_AFTER) search(true);
  }
}

function onLocationError(e) {
  if (state.pos) return; // a brief GPS drop-out; keep the last position
  const denied = e?.code === 1;
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  body.dataset.view = 'error';
  const action = { label: 'Try again', run: start };
  if (denied) fullMessage('Location is turned off', "Allow location for this app in your phone's settings, then try again.", action);
  else fullMessage("We can't find you yet", 'Step outside or near a window and try again.', action);
}

function start() {
  body.dataset.view = 'searching';
  fullMessage('Finding you', 'Allow location if your phone asks.');
  if (demo) return demo.locate(onPosition);
  if (!navigator.geolocation) return onLocationError();
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = navigator.geolocation.watchPosition(
    ({ coords: c }) => onPosition({ lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, heading: c.heading, speed: c.speed }),
    onLocationError,
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
}

$('start').addEventListener('click', start);
$('start-now').addEventListener('click', emergency);
$('emergency').addEventListener('click', emergency);
$('add').addEventListener('click', () => { if (map) placing(); else toast("The map isn't available, so there's nowhere to put the pin."); });
$('recenter').addEventListener('click', () => map?.recenter(state.pos));
addEventListener('resize', setPeek);
document.fonts?.ready.then(setPeek);
drawFilters();
enableDrag();

// The home screen shortcut (?now) goes straight to directions.
if (new URLSearchParams(location.search).has('now')) emergency();

/** Back to the opening screen, ready to look again from wherever you are now. */
function goHome() {
  state.search++; // ignore a search still on its way
  if (watch !== null) navigator.geolocation?.clearWatch(watch);
  watch = null;
  Object.assign(state, { pos: null, places: [], filters: {}, chosen: null, basic: null, urgent: false });
  drawFilters();
  setOpen(false);
  body.dataset.view = 'welcome';
}

// Phones often keep the app running in the background, so a later "open" is really a return.
let leftAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { leftAt = Date.now(); return; }
  const away = leftAt === null ? 0 : Date.now() - leftAt;
  leftAt = null;
  // Don't interrupt someone following the arrow or filling something in.
  if (away > HOME_AFTER && !document.querySelector('dialog[open]') && body.dataset.view !== 'placing') goHome();
});
if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

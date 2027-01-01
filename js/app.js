import { distance, formatDistance, walkMinutes } from './geo.js';
import { fetchPlaces, FILTERS, placesFromTiles, rank } from './places.js';
import { createMap, icon } from './map.js';
import { createGuide } from './guide.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const imperial = /^en-(US|LR)$|^my/.test(navigator.language);
const isDemo = 'demo' in document.documentElement.dataset || new URLSearchParams(location.search).has('demo');
const demo = isDemo ? (await import('./demo.js')).createDemo() : null;

const MAX_ROWS = 80;
const QUICK_AFTER = 2500; // ms before showing what the map already knows
const REFRESH_AFTER = 400; // metres walked before searching again

const state = { pos: null, center: null, places: [], filters: {}, chosen: null, search: 0, drawnAt: null, basic: null };
let map = null;
let watch = null;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const memory = {
  get: () => { try { return localStorage.getItem('gotta-go:started'); } catch { return null; } },
  set: () => { try { localStorage.setItem('gotta-go:started', '1'); } catch { /* private mode */ } },
};

const guide = createGuide({ imperial, demo, onClose: () => render(true) });

// --- Sheet ---

function setPeek() {
  const list = $('list');
  const rows = list.firstElementChild ? 76 : 0;
  const top = list.offsetTop || 0;
  const peek = Math.min(top + rows, innerHeight * 0.7);
  document.documentElement.style.setProperty('--peek', `${Math.round(peek)}px`);
}
function setOpen(open) {
  body.toggleAttribute('data-open', open);
  $('grip').setAttribute('aria-expanded', open);
  $('grip').setAttribute('aria-label', open ? 'Show the map' : 'Show the full list');
  if (!open) $('list').scrollTop = 0;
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
  // Price of a café's restroom is covered by "may need to buy something".
  const shown = p.buy ? missing.filter((m) => m !== 'price') : missing;
  if (shown.length) list.push([`Not listed: ${shown.join(', ')}`, 'unknown']);
  return list;
}

const kindText = (p) =>
  p.buy ? `${p.label}. May need to buy something` : p.label;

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
  card.append(top, line, go);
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
  const notes = [p.name === p.label ? null : p.label, p.open === false ? 'closed now' : p.open ? 'open now' : null, p.free ? 'free' : p.free === false ? 'costs money' : null];
  const note = notes.filter(Boolean).join(', ') || 'Hours not listed';
  text.append(el('b', '', p.name), el('small', '', note[0].toUpperCase() + note.slice(1)));
  const far = el('span', 'far', `${walkMinutes(p.meters)} min`);
  far.append(el('small', '', formatDistance(p.meters, imperial)));
  b.append(badge, text, far);
  b.addEventListener('click', () => { setOpen(false); choose(p.id); });
  return b;
}

function credit() {
  const p = el('p', 'credit');
  if (demo) p.textContent = 'Sample neighborhood with made-up places.';
  else {
    const a = el('a', '', 'OpenStreetMap');
    a.href = 'https://www.openstreetmap.org/copyright';
    p.append('Places come from ', a, ' contributors. Some will be missing or out of date.');
  }
  return p;
}

function current() {
  const { match, unsure } = rank(state.places, state.pos, state.filters, new Date());
  const all = [...match, ...unsure];
  return { match, unsure, nearest: all[0], chosen: all.find((p) => p.id === state.chosen) ?? all[0] };
}

/** Redraw the results. Skipped for tiny movements unless forced, so the list doesn't jitter. */
function render(force) {
  if (body.dataset.view !== 'results' || guide.active) return;
  if (!force && state.drawnAt && distance(state.drawnAt, state.pos) < 10) return;
  state.drawnAt = state.pos;
  const { match, unsure, nearest, chosen } = current();
  $('filters').hidden = false;
  const list = $('list');
  if (!chosen) {
    message('Nothing matches', 'No bathroom around here fits those filters.', {
      label: 'Clear filters',
      run: () => { state.filters = {}; drawFilters(); render(true); map?.frame(state.pos, current().match.slice(0, 3)); },
    });
    list.replaceChildren(credit());
  } else {
    heroCard(chosen, chosen === nearest);
    const nodes = match.slice(0, MAX_ROWS).map(row);
    if (unsure.length) {
      nodes.push(el('h3', '', 'Not confirmed'), el('p', '', "These might fit your filters, but the map doesn't say."), ...unsure.slice(0, MAX_ROWS).map(row));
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
  map?.show([...match.slice(0, MAX_ROWS), ...unsure.slice(0, MAX_ROWS)], chosen?.id);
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

/** Show what the map tiles already contain. Returns false if they hold nothing useful yet. */
function showBasic(status) {
  const places = placesFromTiles(map?.features() ?? []);
  if (!places.length) return false;
  state.places = places;
  state.basic = status;
  body.dataset.view = 'results';
  render(true);
  map?.frame(state.pos, current().match.slice(0, 3));
  return true;
}

async function search(quiet) {
  const id = ++state.search;
  const from = state.pos;
  state.center = from;
  if (!quiet) {
    body.dataset.view = 'searching';
    fullMessage('Looking around you', 'Hang in there.');
  }
  const quick = quiet || demo ? null : setInterval(() => {
    if (id !== state.search || showBasic('waiting')) clearInterval(quick);
  }, QUICK_AFTER);
  try {
    const places = await (demo ? demo.fetchPlaces() : fetchPlaces(from));
    if (id !== state.search) return;
    // Keep the same place selected when its full details arrive.
    const old = state.places.find((p) => p.id === state.chosen);
    if (old) state.chosen = places.find((p) => p.type === old.type && distance(p, old) < 30)?.id ?? null;
    if (places.length || !state.basic) state.places = places;
    if (state.basic) quiet = true;
    state.basic = null;
  } catch {
    if (id !== state.search) return;
    if (state.basic || !quiet) {
      if (state.basic) { state.basic = 'failed'; return render(true); }
      if (showBasic('failed')) return;
    }
    if (quiet) return;
    body.dataset.view = 'error';
    return fullMessage("The search didn't go through", 'You may be offline, or the map search may be busy. Give it a moment.', { label: 'Try again', run: () => search() });
  } finally {
    clearInterval(quick);
  }
  if (!state.places.length) {
    if (quiet) return;
    body.dataset.view = 'error';
    return fullMessage('No bathrooms on the map here', 'Nothing is listed within 15 km. Try again once you reach a town or a main road.', { label: 'Search again', run: () => search() });
  }
  body.dataset.view = 'results';
  render(true);
  if (!quiet) map?.frame(state.pos, current().match.slice(0, 3));
}

function onPosition(p) {
  const first = !state.pos;
  state.pos = p;
  if (first) {
    memory.set();
    try {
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
    if (!demo && distance(state.center, p) > REFRESH_AFTER) search(true);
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
$('recenter').addEventListener('click', () => map?.recenter(state.pos));
addEventListener('resize', setPeek);
document.fonts?.ready.then(setPeek);
drawFilters();
enableDrag();

// After the first visit, skip the welcome: someone is in a hurry.
if (!demo && memory.get()) start();
if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

import { distance } from './geo.js';
import { isOpen } from './hours.js';
import { fetchTilePlaces } from './tiles.js';

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const BUY = 'May need to buy something';
const TICKET = 'May need a ticket';
// Places that usually have a restroom: map tag, what to call an unnamed one, and the catch.
const LIKELY = {
  cafe: ['amenity', 'Café', BUY],
  fast_food: ['amenity', 'Fast food', BUY],
  restaurant: ['amenity', 'Restaurant', BUY],
  bar: ['amenity', 'Bar', BUY],
  pub: ['amenity', 'Pub', BUY],
  fuel: ['amenity', 'Gas station', BUY],
  library: ['amenity', 'Library', null],
  hospital: ['amenity', 'Hospital', null],
  cinema: ['amenity', 'Movie theater', TICKET],
  theatre: ['amenity', 'Theater', TICKET],
  mall: ['shop', 'Shopping mall', null],
  department_store: ['shop', 'Department store', null],
  supermarket: ['shop', 'Grocery store', null],
  wholesale: ['shop', 'Warehouse store', null],
  doityourself: ['shop', 'Hardware store', null],
  hotel: ['tourism', 'Hotel', 'Ask at the front desk'],
  museum: ['tourism', 'Museum', TICKET],
  rest_area: ['highway', 'Rest area', null],
  services: ['highway', 'Highway services', null],
  convenience: ['shop', 'Convenience store', BUY],
  bakery: ['shop', 'Bakery', BUY],
  ice_cream: ['amenity', 'Ice cream shop', BUY],
  nightclub: ['amenity', 'Nightclub', BUY],
  food_court: ['amenity', 'Food court', null],
  marketplace: ['amenity', 'Market', null],
  hardware: ['shop', 'Hardware store', null],
  garden_centre: ['shop', 'Garden center', null],
  townhall: ['amenity', 'Town hall', null],
  courthouse: ['amenity', 'Courthouse', null],
  community_centre: ['amenity', 'Community center', null],
  arts_centre: ['amenity', 'Arts center', null],
  college: ['amenity', 'College', 'May be for students only'],
  university: ['amenity', 'University', 'May be for students only'],
  sports_centre: ['leisure', 'Sports center', 'May be for members only'],
  stadium: ['leisure', 'Stadium', TICKET],
  bowling_alley: ['leisure', 'Bowling alley', BUY],
  bus_station: ['amenity', 'Bus station', TICKET],
  station: ['railway', 'Train station', TICKET],
  motel: ['tourism', 'Motel', 'Ask at the front desk'],
  camp_site: ['tourism', 'Campground', 'May be for campers only'],
  zoo: ['tourism', 'Zoo', TICKET],
  aquarium: ['tourism', 'Aquarium', TICKET],
  theme_park: ['tourism', 'Theme park', TICKET],
};
const KEYS = ['amenity', 'shop', 'tourism', 'highway', 'leisure', 'railway'];

export const FILTERS = [
  { id: 'best', label: 'Best rated', plus: true },
  { id: 'plus', label: 'Plus spots', plus: true },
  { id: 'favorite', label: 'Favorites' },
  { id: 'public', label: 'Public only' },
  { id: 'open', label: 'Open now' },
  { id: 'free', label: 'Free' },
  { id: 'wheelchair', label: 'Wheelchair accessible' },
  { id: 'changing', label: 'Baby changing' },
];

// How far the details search reaches in metres: [likely places, public restrooms].
const RINGS = [[1000, 3000], [2500, 6000], [8000, 16000]];
const ENOUGH = [30, 10];

/** A box reaching `meters` each way. The center is rounded to about 100 m so the exact spot stays on the phone. */
function box(pos, meters) {
  const lat = Number(pos.lat.toFixed(3));
  const lon = Number(pos.lon.toFixed(3));
  const dLat = meters / 111195;
  const dLon = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  return [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map((n) => n.toFixed(4)).join(',');
}

/** Overpass query for one ring. */
export function buildQuery(pos, ring) {
  const near = box(pos, RINGS[ring][0]);
  const kinds = KEYS.map((key) => {
    const values = Object.keys(LIKELY).filter((type) => LIKELY[type][0] === key);
    return `nwr[${key}~"^(${values.join('|')})$"](${near});`;
  });
  return `[out:json][timeout:15];(
nwr[amenity=toilets](${box(pos, RINGS[ring][1])});
nwr[toilets=yes](${near});
${kinds.join('\n')}
);out center tags;`;
}

const yes = (...values) => {
  if (values.some((v) => v === 'yes' || v === 'designated')) return true;
  if (values.some((v) => v === 'no')) return false;
  return null;
};

function parsePlace(el) {
  const t = el.tags ?? {};
  const { lat, lon } = el.center ?? el;
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (/^(no|private)$/.test(t.access) || t.toilets === 'no') return null;

  const restroom = t.amenity === 'toilets';
  const type = restroom ? 'toilets' : KEYS.map((k) => t[k]).find((v, i) => LIKELY[v]?.[0] === KEYS[i]) ?? 'other';
  const [, typeName, terms] = LIKELY[type] ?? [];
  const isPublic = restroom && t.access !== 'customers';
  const fee = restroom ? t.fee ?? (t.charge ? 'yes' : undefined) : t['toilets:fee'];
  return {
    id: `${el.type}/${el.id}`,
    lat,
    lon,
    type,
    kind: isPublic ? 'public' : 'likely',
    name: t.name || (restroom ? (isPublic ? 'Public restroom' : 'Customer restroom') : typeName ?? 'Place with a restroom'),
    label: restroom ? (isPublic ? 'Public restroom' : 'Customer restroom') : typeName ?? 'Has a restroom',
    // The catch, if any: buy something, have a ticket, ask.
    terms: restroom ? (isPublic ? null : BUY) : terms ?? (t.shop && type === 'other' ? BUY : null),
    free: fee === undefined ? null : fee === 'no',
    // For a café, wheelchair=yes describes the café, not its restroom.
    wheelchair: restroom ? yes(t['toilets:wheelchair'], t.wheelchair) : yes(t['toilets:wheelchair']),
    changing: restroom ? yes(t.changing_table, t.diaper) : yes(t.changing_table, t['toilets:changing_table']),
    hours: t.opening_hours ?? null,
  };
}

export const parsePlaces = (json) => (json.elements ?? []).map(parsePlace).filter(Boolean);

/** Places from the map's own tiles: quick and reliable, but without hours, price or access. */
export function placesFromTiles(features) {
  const found = new Map();
  for (const { id, lat, lon, properties } of features) {
    const sub = properties.subclass;
    if (sub !== 'toilets' && !LIKELY[sub]) continue;
    // The map's ids are the OpenStreetMap id times ten, plus 1, 2 or 3 for the kind.
    const type = ['node', 'way', 'relation'][(id % 10) - 1];
    const el = type
      ? { type, id: Math.floor(id / 10) }
      : { type: 'tile', id: `${sub}@${lat.toFixed(4)},${lon.toFixed(4)}` };
    found.set(`${el.type}/${el.id}`, { ...el, lat, lon, tags: { [LIKELY[sub]?.[0] ?? 'amenity']: sub, name: properties.name } });
  }
  return parsePlaces({ elements: [...found.values()] });
}

/** Sorted nearest first, known-closed last. `unsure` holds places with a filtered fact missing. */
export function rank(places, pos, filters, now) {
  const match = [];
  const unsure = [];
  for (const place of places) {
    const p = { ...place, meters: distance(pos, place), open: isOpen(place.hours, now) };
    if (filters.best && !(p.best >= 0)) continue;
    if (filters.plus && !p.plus) continue;
    if (filters.favorite && !p.favorite) continue;
    if (filters.public && p.kind !== 'public') continue;
    const facts = ['open', 'free', 'wheelchair', 'changing'].filter((f) => filters[f]).map((f) => p[f]);
    if (facts.includes(false)) continue;
    (facts.includes(null) ? unsure : match).push(p);
  }
  const order = (a, b) => (a.open === false) - (b.open === false) || (filters.best ? a.best - b.best : 0) || a.meters - b.meters;
  return { match: match.sort(order), unsure: unsure.sort(order) };
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const resting = new Map(); // server -> when we may ask it again

/** Ask the first server; bring in the second if it fails or is slow. First good answer wins. */
async function askOnce(query, fetcher, wait) {
  const servers = SERVERS.filter((url) => !(resting.get(url) > Date.now()));
  if (!servers.length) throw Object.assign(new Error('Every server asked us to wait'), { final: true });
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 18000);
  let done = false;
  const attempt = async (url) => {
    const res = await fetcher(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: stop.signal });
    // "Too many requests": asking again makes the wait longer, so leave it alone for a while.
    if (res.status === 429) resting.set(url, Date.now() + 90000);
    if (!res.ok) throw new Error(`Search returned ${res.status}`);
    const json = await res.json();
    // Overpass reports a timeout as a 200 with a remark and partial data.
    if (/error/i.test(json.remark ?? '')) throw new Error(json.remark);
    done = true;
    return parsePlaces(json);
  };
  const first = attempt(servers[0]);
  const second = servers[1] && Promise.race([wait(2500), first.catch(() => {})]).then(() => {
    if (done) throw new Error('Not needed');
    return attempt(servers[1]);
  });
  try {
    return await Promise.any(second ? [first, second] : [first]);
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** These are free shared servers that are sometimes busy for a moment, so try twice. */
async function ask(query, fetcher, wait) {
  try {
    return await askOnce(query, fetcher, wait);
  } catch (e) {
    if (e.final) throw e;
    await wait(2000);
    return askOnce(query, fetcher, wait);
  }
}

/**
 * Everything around `pos`. First the map's own places (passed to `onBasic` right away), then one
 * search for hours, price and access. Resolves to { places, detailed }.
 */
export async function fetchPlaces(pos, { fetcher = (...a) => fetch(...a), wait = pause, onBasic } = {}) {
  let basic = [];
  try {
    basic = placesFromTiles(await fetchTilePlaces(pos, (f) => placesFromTiles(f).length >= ENOUGH[0], fetcher));
  } catch { /* the search below may still work */ }
  if (basic.length) onBasic?.(basic);

  const within = (meters) => basic.filter((p) => distance(pos, p) < meters).length;
  const widen = !basic.length; // without the map's places we don't know how far to look
  let ring = widen || within(RINGS[0][0]) >= ENOUGH[0] ? 0 : within(RINGS[1][0]) >= ENOUGH[1] ? 1 : 2;
  let found = null;
  for (; ring < RINGS.length; ring++) {
    try {
      found = await ask(buildQuery(pos, ring), fetcher, wait);
    } catch (e) {
      if (found?.length) break;
      if (basic.length) return { places: basic, detailed: false };
      throw e;
    }
    if (!widen || found.length >= (ENOUGH[ring] ?? 0)) break;
  }
  // Inside the searched area the search knows best (it knows which have no restroom). Beyond it, keep the map's places.
  const [near, far] = RINGS[Math.min(ring, RINGS.length - 1)];
  const known = new Set(found.map((p) => p.id));
  const beyond = basic.filter((p) => !known.has(p.id) && distance(pos, p) > (p.type === 'toilets' ? far : near));
  return { places: [...found, ...beyond], detailed: true };
}

/** The nearest `max`, plus nearby public restrooms that closer cafés would push off the end. */
export function trim(places, max) {
  let extra = 60;
  return places.filter((p, i) => i < max || p.favorite || p.mine || (p.kind === 'public' && extra-- > 0));
}

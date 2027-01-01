import { distance } from './geo.js';
import { isOpen } from './hours.js';

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

// Places that usually have a restroom, and what to call an unnamed one.
const LIKELY = {
  cafe: 'Café',
  fast_food: 'Fast food',
  fuel: 'Gas station',
  library: 'Library',
  mall: 'Shopping mall',
  department_store: 'Department store',
};

export const FILTERS = [
  { id: 'public', label: 'Public only' },
  { id: 'open', label: 'Open now' },
  { id: 'free', label: 'Free' },
  { id: 'wheelchair', label: 'Wheelchair accessible' },
  { id: 'changing', label: 'Baby changing' },
];

/** Overpass query. The location is rounded to about 100 m so the exact spot stays on the phone. */
export function buildQuery(pos, wide) {
  const at = `${pos.lat.toFixed(3)},${pos.lon.toFixed(3)}`;
  const [near, far] = wide ? [5000, 15000] : [900, 3000];
  return `[out:json][timeout:12];(
nwr[amenity=toilets](around:${far},${at});
nwr[toilets=yes](around:${near},${at});
nwr[amenity~"^(cafe|fast_food|fuel|library)$"](around:${near},${at});
nwr[shop~"^(mall|department_store)$"](around:${near},${at});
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
  const type = restroom ? 'toilets' : LIKELY[t.amenity] ? t.amenity : LIKELY[t.shop] ? t.shop : 'other';
  const isPublic = restroom && t.access !== 'customers';
  const fee = restroom ? t.fee ?? (t.charge ? 'yes' : undefined) : t['toilets:fee'];
  return {
    id: `${el.type}/${el.id}`,
    lat,
    lon,
    type,
    kind: isPublic ? 'public' : 'likely',
    customers: restroom && !isPublic,
    name: t.name || (restroom ? (isPublic ? 'Public restroom' : 'Customer restroom') : LIKELY[type] ?? 'Place with a restroom'),
    label: restroom ? (isPublic ? 'Public restroom' : 'Customer restroom') : LIKELY[type] ?? 'Has a restroom',
    confirmed: restroom || t.toilets === 'yes',
    free: fee === undefined ? null : fee === 'no',
    // For a café, wheelchair=yes describes the café, not its restroom.
    wheelchair: restroom ? yes(t['toilets:wheelchair'], t.wheelchair) : yes(t['toilets:wheelchair']),
    changing: restroom ? yes(t.changing_table, t.diaper) : yes(t.changing_table, t['toilets:changing_table']),
    hours: t.opening_hours ?? null,
  };
}

export const parsePlaces = (json) => (json.elements ?? []).map(parsePlace).filter(Boolean);

/** Sorted nearest first, known-closed last. `unsure` holds places with a filtered fact missing. */
export function rank(places, pos, filters, now) {
  const match = [];
  const unsure = [];
  for (const place of places) {
    const p = { ...place, meters: distance(pos, place), open: isOpen(place.hours, now) };
    if (filters.public && p.kind !== 'public') continue;
    const facts = ['open', 'free', 'wheelchair', 'changing'].filter((f) => filters[f]).map((f) => p[f]);
    if (facts.includes(false)) continue;
    (facts.includes(null) ? unsure : match).push(p);
  }
  const order = (a, b) => (a.open === false) - (b.open === false) || a.meters - b.meters;
  return { match: match.sort(order), unsure: unsure.sort(order) };
}

async function ask(query, fetcher) {
  let error;
  for (const url of SERVERS) {
    try {
      const res = await fetcher(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(14000),
      });
      if (!res.ok) throw new Error(`Search returned ${res.status}`);
      const json = await res.json();
      // Overpass reports a timeout as a 200 with a remark and partial data.
      if (/error/i.test(json.remark ?? '')) throw new Error(json.remark);
      return parsePlaces(json);
    } catch (e) {
      error = e;
    }
  }
  throw error;
}

/** Places around `pos`, looking further out if there are fewer than five. */
export async function fetchPlaces(pos, fetcher = (...a) => fetch(...a)) {
  const nearby = await ask(buildQuery(pos, false), fetcher);
  if (nearby.length >= 5) return nearby;
  try {
    return await ask(buildQuery(pos, true), fetcher);
  } catch (e) {
    if (nearby.length) return nearby;
    throw e;
  }
}

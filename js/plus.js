// Gotta Go Plus: membership, members' places, and payment links.
// The phone makes up a private code before paying; the code is the membership.
import { distance } from './geo.js';

const KEY = 'gotta-go:plus';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // none that look alike
const LABELS = { nyc: 'Official NYC restroom', usdot: 'Highway rest stop', secret: 'Secret spot' };
const SAME_PLACE = 60; // metres

export const PRICE = '$5.99';
export const showCode = (code) => code.replace(/[^A-Z0-9]/gi, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1-');

const newCode = () => [...crypto.getRandomValues(new Uint8Array(16))].map((n) => LETTERS[n % 32]).join('');

/** Add members' places to the search results. Where the map already has the restroom, fill in its missing details instead. */
export function mergeExtra(places, extra) {
  if (!extra.length) return places;
  const out = [...places];
  const taken = new Set(places.map((p) => p.id));
  const known = [];
  places.forEach((p, i) => { if (p.type === 'toilets' || p.type === 'library') known.push([p, i]); });
  for (const e of extra) {
    if (taken.has(e.id)) continue;
    taken.add(e.id);
    const twin = e.kind === 'secret' ? null : known.find(([p]) => distance(p, e) < SAME_PLACE);
    if (twin) {
      const p = out[twin[1]];
      out[twin[1]] = { ...p, wheelchair: p.wheelchair ?? e.wheelchair, changing: p.changing ?? e.changing, hours: p.hours ?? e.hours };
      continue;
    }
    out.push({
      id: e.id, lat: e.lat, lon: e.lon, type: 'toilets', kind: 'public', plus: true, secret: e.kind === 'secret',
      name: e.name, label: LABELS[e.kind] ?? 'Public restroom', terms: e.seasonal ? 'Only open part of the year' : null, tip: e.note || '',
      free: e.kind === 'nyc' ? true : null, wheelchair: e.wheelchair, changing: e.changing, hours: e.hours,
    });
  }
  return out;
}

export function createPlus(config, { storage, fetcher = (...a) => fetch(...a) }) {
  let saved = { code: null, member: false, status: null, until: null };
  try { saved = { ...saved, ...JSON.parse(storage.getItem(KEY)) }; } catch { /* nothing saved */ }
  const keep = (next) => {
    saved = { ...saved, ...next };
    try { storage.setItem(KEY, JSON.stringify(saved)); } catch { /* asks again next time */ }
  };
  const call = async (path, body) => {
    const res = await fetcher(`${config.url}${path}`, {
      method: 'POST', headers: { apikey: config.key, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error(`Plus returned ${res.status}`), { reason: json?.error ?? json?.code });
    return json;
  };
  const rpc = (name, body) => call(`/rest/v1/rpc/${name}`, body);
  const pay = async (action) => (await call('/functions/v1/plus', { action, code: saved.code })).url;

  return {
    get member() { return saved.member; },
    get code() { return saved.code; },
    get status() { return saved.status; },
    get until() { return saved.until; },
    /** Ask the server whether this phone's code is still good. Offline, the last answer stands. */
    async refresh() {
      if (!saved.code) return false;
      keep(await rpc('plus_check', { code: saved.code }));
      return saved.member;
    },
    /** Use a code from another phone. Only replaces this phone's code if it works. */
    async use(code) {
      const answer = await rpc('plus_check', { code });
      if (answer.member) keep({ code: code.replace(/[^A-Z0-9]/gi, '').toUpperCase(), ...answer });
      return answer.member;
    },
    buy() {
      if (!saved.code) keep({ code: newCode() });
      return pay('checkout');
    },
    manage: () => pay('manage'),
    places: (pos) => rpc('plus_places', { code: saved.code, lat: Number(pos.lat.toFixed(3)), lon: Number(pos.lon.toFixed(3)) }),
    rescue: (pos) => rpc('emergency_places', { lat: Number(pos.lat.toFixed(3)), lon: Number(pos.lon.toFixed(3)) }),
    best: (ids) => rpc('plus_best', { code: saved.code, places: ids.slice(0, 1500) }),
    share: (place, note) => rpc('plus_share', { code: saved.code, name: place.name, note, lat: place.lat, lon: place.lon }),
    report: (id) => rpc('plus_report', { code: saved.code, id: Number(id.split('/')[1]) }),
  };
}

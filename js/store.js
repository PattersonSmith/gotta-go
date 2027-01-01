// What you've saved about places: favorites, hidden, notes, your rating, and ones you added.
// It lives on this phone only.
import { distance } from './geo.js';

const KEY = 'gotta-go:places';
const SAVED_RANGE = 50000; // show saved places within this many metres
const EMPTY = { favorite: false, hidden: false, note: '', stars: 0 };

/** Places from map tiles have temporary ids, so match those by kind, name and spot. */
const same = (a, b) =>
  a.id === b.id ||
  ((a.id.startsWith('tile/') || b.id.startsWith('tile/')) && a.type === b.type && a.name === b.name && distance(a, b) < 30);

export function createStore(storage) {
  let entries = [];
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (Array.isArray(saved)) entries = saved.filter((e) => e?.place?.id && Number.isFinite(e.place.lat) && Number.isFinite(e.place.lon) && !(e.place.mine && e.hidden)); // ones you added and deleted are gone for good after a restart
  } catch { /* nothing saved, or storage is off */ }

  /** Returns false if the phone refused to save. */
  const save = () => {
    try { storage.setItem(KEY, JSON.stringify(entries)); return true; } catch { return false; }
  };
  const find = (place) => entries.find((e) => same(e.place, place));
  const strip = ({ id, lat, lon, type, kind, name, label, terms, free, wheelchair, changing, hours, mine, plus, secret, tip }) =>
    ({ id, lat, lon, type, kind, name, label, terms, free, wheelchair, changing, hours, mine, plus, secret, tip });

  return {
    get: (place) => ({ ...EMPTY, ...find(place) }),
    set(place, patch) {
      const entry = find(place) ?? { ...EMPTY, place: strip(place) };
      entries = entries.filter((e) => e !== entry);
      const next = { ...entry, ...patch };
      if (next.place.mine || next.favorite || next.hidden || next.note || next.stars) entries.push(next);
      return save();
    },
    add(pos, name, note) {
      const place = {
        id: `mine/${Date.now()}`, lat: pos.lat, lon: pos.lon, type: 'toilets', kind: 'public', mine: true,
        name: name || 'My bathroom', label: 'Added by you', terms: null, free: null, wheelchair: null, changing: null, hours: null,
      };
      entries.push({ ...EMPTY, place, note });
      return { place, saved: save() };
    },
    hiddenCount: () => entries.filter((e) => e.hidden && !e.place.mine).length,
    unhideAll() {
      for (const e of entries.filter((x) => x.hidden && !x.place.mine)) this.set(e.place, { hidden: false });
    },
    /** Search results with your saved details added, hidden ones gone, and your own places included. */
    apply(places, pos) {
      const used = new Set();
      const out = [];
      for (const p of places) {
        const e = find(p);
        if (e) {
          used.add(e);
          if (e.place.id.startsWith('tile/') && !p.id.startsWith('tile/')) e.place = strip(p);
        }
        if (!e?.hidden) out.push({ ...p, favorite: Boolean(e?.favorite), myNote: e?.note ?? '', myStars: e?.stars ?? 0 });
      }
      for (const e of entries) {
        if (used.has(e) || e.hidden || !(e.place.mine || e.favorite) || distance(pos, e.place) > SAVED_RANGE) continue;
        out.push({ ...e.place, favorite: e.favorite, myNote: e.note, myStars: e.stars });
      }
      return out;
    },
  };
}

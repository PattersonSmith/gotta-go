// The trip planner: places you'll be later, and the bathrooms closest to each.
import { distance, formatDistance, walkMinutes } from './geo.js';
import { fetchTilePlaces } from './tiles.js';
import { placesFromTiles } from './places.js';
import { mergeExtra } from './plus.js';

const KEY = 'gotta-go:trip';

export function createTrips(storage, { plus, demo }) {
  let stops = [];
  try { const s = JSON.parse(storage.getItem(KEY)); if (Array.isArray(s)) stops = s.filter((x) => Number.isFinite(x?.lat) && Number.isFinite(x?.lon)); } catch { /* none yet */ }
  const save = () => { try { storage.setItem(KEY, JSON.stringify(stops)); } catch { /* lasts until the app closes */ } };
  return {
    get stops() { return stops; },
    add(spot, name) { stops = [...stops, { id: Date.now(), name: name || `Stop ${stops.length + 1}`, lat: spot.lat, lon: spot.lon }]; save(); },
    remove(id) { stops = stops.filter((s) => s.id !== id); save(); },
    /** The three closest bathrooms to a stop, public ones first when they're nearly as close. */
    async near(stop) {
      const places = demo ? (await demo.fetchPlaces()).places
        : placesFromTiles(await fetchTilePlaces(stop, (f) => placesFromTiles(f).length >= 3, (...a) => fetch(...a)));
      const extra = await plus.places(stop).catch(() => []);
      return mergeExtra(places, extra)
        .map((p) => ({ ...p, meters: distance(stop, p) }))
        .sort((a, b) => a.meters + (a.kind === 'public' ? 0 : 150) - (b.meters + (b.kind === 'public' ? 0 : 150)))
        .slice(0, 3);
    },
    text: (p, imperial) => `${walkMinutes(p.meters)} min walk, ${formatDistance(p.meters, imperial)}`,
  };
}

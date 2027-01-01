// An invented neighborhood in the middle of the ocean, for trying the app without real location or data.
import { parsePlaces } from './places.js';

const HOME = { lat: 45, lon: -30 };
const M_LAT = 1 / 111195;
const M_LON = M_LAT / Math.cos((45 * Math.PI) / 180);
// Metres east and north of home, turned a little so the streets aren't a plain grid.
const at = (x, y) => {
  const a = 0.22;
  return [HOME.lon + (x * Math.cos(a) - y * Math.sin(a)) * M_LON, HOME.lat + (x * Math.sin(a) + y * Math.cos(a)) * M_LAT];
};
const feature = (layer, cls, type, coordinates) => ({ type: 'Feature', properties: { layer, class: cls }, geometry: { type, coordinates } });
const box = (x, y, w, h) => [[at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h), at(x, y)]];

function neighborhood() {
  const out = [];
  const xs = [-1290, -1130, -950, -790, -610, -450, -290, -110, 50, 210, 390, 550, 730, 890, 1070, 1230];
  const ys = [-1480, -1340, -1180, -1040, -880, -740, -600, -440, -300, -160, -20, 140, 280, 420, 580, 720, 880, 1020, 1180];
  const river = (x) => 560 + 70 * Math.sin(x / 260);
  const bank = [];
  for (let x = -1700; x <= 1700; x += 50) bank.push(x);
  const inPark = (x, y) => x >= 50 && x < 390 && y >= 140 && y < 420;
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) {
      const [x, y, w, h] = [xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]];
      if (inPark(x, y) || (y < 720 && y + h > 440)) continue;
      const cut = 0.35 + ((i * 7 + j * 5) % 4) * 0.1;
      out.push(feature('building', '', 'Polygon', box(x + 15, y + 15, (w - 30) * cut, h - 30)));
      out.push(feature('building', '', 'Polygon', box(x + 23 + (w - 30) * cut, y + 15, (w - 30) * (1 - cut) - 8, (h - 30) * 0.6)));
    }
  out.push(feature('park', '', 'Polygon', box(58, 148, 324, 264)));
  out.push(feature('transportation', 'path', 'LineString', [at(50, 140), at(180, 250), at(270, 270), at(390, 420)]));
  out.push(feature('transportation', 'path', 'LineString', [at(50, 400), at(180, 250)]));
  xs.forEach((x, i) => {
    const cls = i % 5 === 2 ? 'primary' : 'minor';
    if (cls === 'primary') return out.push(feature('transportation', cls, 'LineString', [at(x, -1480), at(x, 1180)]));
    for (const [a, b] of x > 50 && x < 390 ? [[-1480, 140], [720, 1180]] : [[-1480, 420], [720, 1180]])
      out.push(feature('transportation', cls, 'LineString', [at(x, a), at(x, b)]));
  });
  ys.forEach((y, i) => {
    if (y === 580) return;
    for (const [a, b] of y > 140 && y < 420 ? [[-1290, 50], [390, 1230]] : [[-1290, 1230]])
      out.push(feature('transportation', i === 9 ? 'primary' : 'minor', 'LineString', [at(a, y), at(b, y)]));
  });
  out.push(feature('water', '', 'Polygon', [[...bank.map((x) => at(x, river(x) - 45)), ...bank.reverse().map((x) => at(x, river(x) + 45)), at(-1700, river(-1700) - 45)]]));
  return { type: 'FeatureCollection', features: out };
}

const SPOTS = [
  [120, 190, { amenity: 'toilets', name: 'Fernside Park Restroom', fee: 'no', wheelchair: 'yes', changing_table: 'yes', opening_hours: '24/7' }],
  [-95, 120, { amenity: 'cafe', name: 'Second Cup of Joy', opening_hours: '00:00-24:00' }],
  [-280, -150, { amenity: 'fuel', name: 'Corner Fuel', opening_hours: '24/7', toilets: 'yes' }],
  [225, -145, { amenity: 'fast_food', name: 'Patty Palace' }],
  [-300, 290, { amenity: 'library', name: 'Alder Street Library', 'toilets:wheelchair': 'yes' }],
  [70, -310, { amenity: 'toilets', fee: 'yes', wheelchair: 'no', opening_hours: '24/7' }],
  [405, 300, { amenity: 'toilets', name: 'Riverside Restroom', fee: 'no', wheelchair: 'yes' }],
  [-460, 40, { shop: 'mall', name: 'Linden Mall', 'toilets:wheelchair': 'yes', changing_table: 'yes' }],
  [-130, -450, { amenity: 'cafe', name: 'Slow Drip' }],
  [410, -300, { amenity: 'toilets', name: 'Market Square Restroom', fee: 'no', opening_hours: 'Mo-Su off' }],
  [-600, 290, { amenity: 'fast_food', name: 'Noodle Window' }],
  [560, 60, { amenity: 'cafe', name: 'The Daily Crumb' }],
];

/** Pretend shared ratings, kept only while the page is open. */
function sampleRatings() {
  const known = new Map([['node/0', [23, 5]], ['node/1', [9, 2]], ['node/2', [7, 3]], ['node/5', [4, 3]]]);
  const mine = new Map();
  return {
    enabled: true,
    shareable: (id) => id.startsWith('node/'),
    learn() {},
    load: async () => true,
    get: (id) => { const v = known.get(id); return v ? { average: v[0] / v[1], count: v[1] } : null; },
    async rate(id, stars) {
      const [total, count] = known.get(id) ?? [0, 0];
      known.set(id, [total - (mine.get(id) ?? 0) + stars, count + (mine.has(id) ? 0 : 1)]);
      mine.set(id, stars);
    },
  };
}

/** A pretend membership with two made-up members' places. */
function samplePlus() {
  let member = false;
  const spot = (id, kind, name, x, y, note = '') => ({ id, kind, name, lon: at(x, y)[0], lat: at(x, y)[1], wheelchair: kind === 'secret' ? null : true, changing: null, hours: kind === 'secret' ? null : '24/7', seasonal: false, note });
  const spots = [spot('spot/1', 'secret', 'Hotel lobby, second floor', 30, -75, 'Past the elevators, on the left'), spot('official/1', 'nyc', 'Canal Plaza Restroom', -190, 60)];
  spots[1].kind = 'sample';
  return {
    get member() { return member; }, code: null, status: 'tester', until: null,
    refresh: async () => member,
    async use() { return false; },
    async buy() { member = true; return null; },
    manage: async () => null,
    places: async () => spots,
    rescue: async () => spots,
    best: async () => [['node/0', 4.6, 5], ['node/1', 4.5, 2]].map(([place, average, count]) => ({ place, average, count })),
    async share() {},
    async report() {},
  };
}

export function createDemo() {
  const elements = SPOTS.map(([x, y, tags], id) => ({ type: 'node', id, lon: at(x, y)[0], lat: at(x, y)[1], tags }));
  let pos = { ...HOME, accuracy: 5 };
  let timer;
  return {
    geojson: neighborhood(),
    ratings: sampleRatings(),
    plus: samplePlus(),
    async fetchPlaces() {
      await new Promise((r) => setTimeout(r, 1800));
      return { places: parsePlaces({ elements }), detailed: true };
    },
    locate(onPosition) {
      setTimeout(() => onPosition(pos), 500);
      this.emit = onPosition;
    },
    /** Walk to the place in about 12 seconds, looking around a little on the way. */
    walk(to, onHeading, bearing) {
      const from = pos;
      let step = 0;
      const steps = 48;
      timer = setInterval(() => {
        step++;
        const f = Math.min(1, step / steps);
        pos = { lat: from.lat + (to.lat - from.lat) * f, lon: from.lon + (to.lon - from.lon) * f, accuracy: 5 };
        onHeading(bearing + 75 * Math.cos(step / 5) * (1 - f));
        this.emit(pos);
        if (f === 1) clearInterval(timer);
      }, 250);
    },
    stop: () => clearInterval(timer),
  };
}

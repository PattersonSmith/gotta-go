import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, parsePlaces, placesFromTiles, rank, fetchPlaces, trim } from '../js/places.js';

const pos = { lat: 40.123456, lon: -74.654321 };
const noon = new Date(2026, 5, 1, 12);
const node = (id, tags, dLat = 0.001) => ({ type: 'node', id, lat: pos.lat + dLat, lon: pos.lon, tags });
const parse = (...elements) => parsePlaces({ elements });

test('query rounds the location before sending it', () => {
  assert.equal(buildQuery(pos, 0), buildQuery({ lat: 40.12349, lon: -74.65399 }, 0));
  assert.doesNotMatch(buildQuery(pos, 0), /40\.123456|74\.654321/);
});

test('public restrooms and likely spots are told apart', () => {
  const [wc, cafe] = parse(node(1, { amenity: 'toilets', fee: 'no' }), node(2, { amenity: 'cafe', name: 'Bean' }));
  assert.equal(wc.kind, 'public');
  assert.equal(wc.name, 'Public restroom');
  assert.equal(wc.free, true);
  assert.equal(cafe.kind, 'likely');
  assert.equal(cafe.name, 'Bean');
  assert.equal(cafe.free, null);
});

test('private restrooms and places without one are left out', () => {
  assert.equal(parse(
    node(1, { amenity: 'toilets', access: 'private' }),
    node(2, { amenity: 'toilets', access: 'no' }),
    node(3, { amenity: 'cafe', toilets: 'no' }),
    node(4, { amenity: 'fuel', access: 'private' }),
  ).length, 0);
});

test('customer-only restrooms are not shown as public', () => {
  assert.equal(parse(node(1, { amenity: 'toilets', access: 'customers' }))[0].kind, 'likely');
});

test('an accessible building does not mean an accessible restroom', () => {
  const [cafe, known] = parse(
    node(1, { amenity: 'cafe', wheelchair: 'yes' }),
    node(2, { amenity: 'cafe', 'toilets:wheelchair': 'yes' }));
  assert.equal(cafe.wheelchair, null);
  assert.equal(known.wheelchair, true);
});

test('ways use their center; elements without a position are skipped', () => {
  const out = parse(
    { type: 'way', id: 1, center: { lat: 1, lon: 2 }, tags: { amenity: 'toilets' } },
    { type: 'way', id: 2, tags: { amenity: 'toilets' } });
  assert.deepEqual(out.map((p) => [p.id, p.lat, p.lon]), [['way/1', 1, 2]]);
});

test('rank sorts by distance and leaves known-closed places to the end', () => {
  const places = parse(
    node(1, { amenity: 'toilets' }, 0.003),
    node(2, { amenity: 'toilets', opening_hours: '01:00-02:00' }, 0.001),
    node(3, { amenity: 'cafe' }, 0.002));
  const { match } = rank(places, pos, {}, noon);
  assert.deepEqual(match.map((p) => p.id), ['node/3', 'node/1', 'node/2']);
  assert.equal(match[2].open, false);
});

test('filters never count unknown as yes, and drop a known no', () => {
  const places = parse(
    node(1, { amenity: 'toilets', fee: 'yes' }, 0.001),
    node(2, { amenity: 'toilets' }, 0.002),
    node(3, { amenity: 'toilets', fee: 'no' }, 0.003));
  const { match, unsure } = rank(places, pos, { free: true }, noon);
  assert.deepEqual(match.map((p) => p.id), ['node/3']);
  assert.deepEqual(unsure.map((p) => p.id), ['node/2']);
});

test('public-only filter', () => {
  const places = parse(node(1, { amenity: 'toilets' }), node(2, { amenity: 'cafe' }));
  assert.deepEqual(rank(places, pos, { public: true }, noon).match.map((p) => p.id), ['node/1']);
});

const reply = (body, ok = true, status = ok ? 200 : 504) => ({ ok, status, json: async () => body });
const now = async () => {};
const many = { elements: Array.from({ length: 30 }, (_, i) => node(i, { amenity: 'toilets' })) };
/** A fetcher whose map tiles are down, so only the search answers. */
const searchOnly = (search) => async (url, o) => {
  if (!url.includes('/interpreter')) throw new TypeError('no map');
  return search(url, o);
};

test('falls back to the second server on errors and partial answers', async () => {
  for (const bad of [reply({}, false), reply({ elements: [], remark: 'runtime error: Query timed out' })]) {
    const urls = [];
    const out = await fetchPlaces(pos, { fetcher: searchOnly((url) => (urls.push(url), urls.length === 1 ? bad : reply(many))), wait: now });
    assert.equal(out.places.length, 30);
    assert.notEqual(urls[0], urls[1]);
  }
});

test('rejects when everything fails', async () => {
  await assert.rejects(fetchPlaces(pos, { fetcher: async () => { throw new TypeError('offline'); }, wait: now }));
});

test('looks further out when little is nearby, and keeps the finds if that fails', async () => {
  const never = () => new Promise(() => {});
  let n = 0;
  const wide = await fetchPlaces(pos, { fetcher: searchOnly(() => reply(n++ ? many : { elements: [] })), wait: never });
  assert.equal(wide.places.length, 30);
  n = 0;
  const kept = await fetchPlaces(pos, { fetcher: searchOnly(() => { if (n++) throw new TypeError(); return reply({ elements: [node(1, { amenity: 'toilets' })] }); }), wait: now });
  assert.equal(kept.places.length, 1);
});

test('a busy moment is retried', async () => {
  let n = 0;
  const out = await fetchPlaces(pos, { fetcher: searchOnly(() => (++n <= 2 ? reply({}, false) : reply(many))), wait: now });
  assert.equal(out.places.length, 30);
});

test('a slow first server does not hold up the second', async () => {
  const out = await fetchPlaces(pos, { fetcher: searchOnly((url) => (url.includes('overpass-api') ? new Promise(() => {}) : reply(many))), wait: now });
  assert.equal(out.places.length, 30);
});

test('each kind of place says what the catch is', () => {
  const terms = parse(node(1, { amenity: 'restaurant' }), node(2, { amenity: 'library' }), node(3, { leisure: 'playground', toilets: 'yes' }),
    node(4, { amenity: 'toilets', access: 'customers' }), node(5, { shop: 'bakery', toilets: 'yes' }), node(6, { amenity: 'toilets' }),
    node(7, { tourism: 'hotel' }), node(8, { tourism: 'museum' })).map((p) => p.terms);
  const buy = 'May need to buy something';
  assert.deepEqual(terms, [buy, null, null, buy, buy, null, 'Ask at the front desk', 'May need a ticket']);
});

test('public restrooms survive a street full of cafés', () => {
  const cafes = Array.from({ length: 200 }, (_, i) => ({ id: i, kind: 'likely' }));
  const out = trim([...cafes, { id: 'wc', kind: 'public' }], 100);
  assert.equal(out.length, 101);
  assert.equal(out.at(-1).id, 'wc');
});

test('favorites filter', () => {
  const places = parse(node(1, { amenity: 'toilets' }), node(2, { amenity: 'toilets' }));
  places[1].favorite = true;
  assert.deepEqual(rank(places, pos, { favorite: true }, noon).match.map((p) => p.id), ['node/2']);
});

const poi = (id, subclass, name, north = 0) => ({ id, lat: pos.lat + north, lon: pos.lon, properties: { subclass, name } });

test('places from map tiles use real ids and claim no details', () => {
  const out = placesFromTiles([poi(11, 'toilets'), poi(11, 'toilets'), poi(22, 'mall', 'M'), poi(31, 'bank')]);
  assert.deepEqual(out.map((p) => [p.id, p.name, p.free, p.hours]), [['node/1', 'Public restroom', null, null], ['way/2', 'M', null, null]]);
});

test('a server that says "too many requests" is left alone', async () => {
  let n = 0;
  const fetcher = searchOnly(() => (n++, reply({}, false, 429)));
  await assert.rejects(fetchPlaces(pos, { fetcher, wait: now }));
  await assert.rejects(fetchPlaces(pos, { fetcher, wait: now }));
  assert.equal(n, 2, 'each server is asked once, then not again');
});

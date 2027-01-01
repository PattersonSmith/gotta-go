import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, parsePlaces, placesFromTiles, rank, fetchPlaces } from '../js/places.js';

const pos = { lat: 40.123456, lon: -74.654321 };
const noon = new Date(2026, 5, 1, 12);
const node = (id, tags, dLat = 0.001) => ({ type: 'node', id, lat: pos.lat + dLat, lon: pos.lon, tags });
const parse = (...elements) => parsePlaces({ elements });

test('query rounds the location before sending it', () => {
  const q = buildQuery(pos, false);
  assert.match(q, /40\.123,-74\.654/);
  assert.doesNotMatch(q, /40\.1234/);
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

const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 504, json: async () => body });
const now = async () => {};
const five = { elements: [1, 2, 3, 4, 5].map((i) => node(i, { amenity: 'toilets' })) };

test('falls back to the second server on errors and partial answers', async () => {
  for (const bad of [reply({}, false), reply({ elements: [], remark: 'runtime error: Query timed out' })]) {
    const urls = [];
    const out = await fetchPlaces(pos, async (url) => (urls.push(url), urls.length === 1 ? bad : reply(five)), now);
    assert.equal(out.length, 5);
    assert.notEqual(urls[0], urls[1]);
  }
});

test('rejects when every server fails', async () => {
  await assert.rejects(fetchPlaces(pos, async () => { throw new TypeError('offline'); }, now));
});

test('looks further out when little is nearby', async () => {
  const bodies = [];
  const out = await fetchPlaces(pos, async (_, o) => {
    bodies.push(String(o.body));
    return reply(bodies.length === 1 ? { elements: [] } : five);
  }, () => new Promise(() => {}));
  assert.equal(bodies.length, 2);
  assert.notEqual(bodies[0], bodies[1]);
  assert.equal(out.length, 5);
});

test('keeps the nearby results if only the wider search fails', async () => {
  let n = 0;
  const out = await fetchPlaces(pos, async () => {
    if (n++) throw new TypeError('offline');
    return reply({ elements: [node(1, { amenity: 'toilets' })] });
  }, now);
  assert.equal(out.length, 1);
});

test('a busy moment is retried', async () => {
  let n = 0;
  const out = await fetchPlaces(pos, async () => (++n <= 2 ? reply({}, false) : reply(five)), now);
  assert.equal(out.length, 5);
  assert.equal(n, 3);
});

test('a slow first server does not hold up the second', async () => {
  const out = await fetchPlaces(pos, async (url) => (url.includes('overpass-api') ? new Promise(() => {}) : reply(five)), now);
  assert.equal(out.length, 5);
});

test('only businesses mention buying something', () => {
  const buy = parse(node(1, { amenity: 'cafe' }), node(2, { amenity: 'library' }), node(3, { leisure: 'playground', toilets: 'yes' }),
    node(4, { amenity: 'toilets', access: 'customers' }), node(5, { shop: 'bakery', toilets: 'yes' }), node(6, { amenity: 'toilets' })).map((p) => p.buy);
  assert.deepEqual(buy, [true, false, false, true, true, false]);
});

test('places from map tiles are deduplicated and claim no details', () => {
  const point = (subclass, lon, name) => ({ geometry: { type: 'Point', coordinates: [lon, 40] }, properties: { subclass, name } });
  const out = placesFromTiles([point('toilets', 1), point('toilets', 1.000001), point('mall', 2, 'M'), point('bank', 3)]);
  assert.deepEqual(out.map((p) => [p.type, p.name, p.free, p.hours]), [['toilets', 'Public restroom', null, null], ['mall', 'M', null, null]]);
});

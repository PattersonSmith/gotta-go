import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTile, fetchTilePlaces, tileAt } from '../js/tiles.js';
import { fetchPlaces } from '../js/places.js';

// A tiny encoder for the same format.
const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } return [...out, n]; };
const num = (f, n) => [...varint(f * 8), ...varint(n)];
const len = (f, bytes) => [...varint(f * 8 + 2), ...varint(bytes.length), ...bytes];
const str = (f, s) => len(f, [...new TextEncoder().encode(s)]);
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const feature = (id, x, y) => len(2, [...num(1, id), ...len(2, [0, 0, 1, 1]), ...num(3, 1), ...len(4, [9, ...varint(zig(x)), ...varint(zig(y))])]);
const tileOf = (kind, ...features) => new Uint8Array(len(3, [...str(1, 'poi'), ...features.flat(), ...str(3, 'subclass'), ...str(3, 'name'), ...len(4, str(1, kind)), ...len(4, str(1, 'Café é')), ...num(5, 4096), ...num(15, 2)]));
const tile = (...features) => tileOf('toilets', ...features);

test('reads places, big ids and accents, and skips the overlap with neighbours', () => {
  const pos = { lat: 41.7508, lon: -88.1535 };
  const [x, y] = tileAt(pos);
  const out = decodeTile(tile(feature(123456789011, 2048, 2048), feature(21, -5, 10), feature(31, 4096, 10)), x, y);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 123456789011);
  assert.deepEqual(out[0].properties, { subclass: 'toilets', name: 'Café é' });
  assert.ok(Math.abs(out[0].lat - pos.lat) < 0.02 && Math.abs(out[0].lon - pos.lon) < 0.02);
});

test('looks further out until there is enough, and survives a missing tile', async () => {
  let tiles = 0;
  const fetcher = async (url) => {
    if (url.endsWith('planet')) return { ok: true, json: async () => ({ tiles: ['https://t/{z}/{x}/{y}'] }) };
    if (++tiles === 2) return { ok: false, status: 404 };
    return { ok: true, arrayBuffer: async () => tile(feature(tiles * 10 + 1, 5, 5)).buffer };
  };
  const out = await fetchTilePlaces({ lat: 40, lon: -74 }, (f) => f.length >= 20, fetcher);
  assert.equal(tiles, 25);
  assert.equal(out.length, 24);
});

test('map places show first; the search then corrects what it covers and leaves the rest', async () => {
  const pos = { lat: 41.7508, lon: -88.1535 };
  const [x, y] = tileAt(pos);
  const at = decodeTile(tile(feature(11, 2048, 2048)), x, y)[0]; // stand in the middle of the tile
  const fetcher = async (url) => {
    if (url.endsWith('planet')) return { ok: true, json: async () => ({ tiles: ['https://t/{x}/{y}'] }) };
    if (url.includes('interpreter')) return { ok: true, json: async () => ({ elements: [{ type: 'node', id: 7, lat: at.lat, lon: at.lon, tags: { amenity: 'toilets', fee: 'no' } }] }) };
    const [tx, ty] = url.split('/').slice(-2).map(Number);
    const id = tx === x && ty === y ? 11 : ((tx % 1000) * 1000 + (ty % 1000)) * 10 + 1;
    return { ok: true, arrayBuffer: async () => tileOf('cafe', feature(id, 2048, 2048)).buffer };
  };
  let basic;
  const { places, detailed } = await fetchPlaces(at, { fetcher, onBasic: (b) => { basic = b; } });
  const ids = places.map((p) => p.id);
  assert.equal(basic.length, 81);
  assert.equal(detailed, true);
  assert.ok(ids.includes('node/7'), 'found by the search');
  assert.ok(!ids.includes('node/1'), 'on the map, but the search says it has no restroom');
  assert.ok(ids.length > 1 && ids.length < 81, 'places beyond the searched area are kept');
});

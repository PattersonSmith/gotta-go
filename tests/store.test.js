import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';

const memory = (start) => { let v = start ?? null; return { getItem: () => v, setItem: (_, x) => { v = x; } }; };
const pos = { lat: 40, lon: -74 };
const wc = { id: 'node/1', lat: 40.001, lon: -74, type: 'toilets', kind: 'public', name: 'A' };

test('saved details survive a restart', () => {
  const s = memory();
  createStore(s).set(wc, { favorite: true, note: 'code 1234' });
  const [p] = createStore(s).apply([wc], pos);
  assert.equal(p.favorite, true);
  assert.equal(p.myNote, 'code 1234');
});
test('hidden places go away and can come back', () => {
  const store = createStore(memory());
  store.set(wc, { hidden: true });
  assert.equal(store.apply([wc], pos).length, 0);
  assert.equal(store.hiddenCount(), 1);
  store.unhideAll();
  assert.equal(store.apply([wc], pos).length, 1);
  assert.equal(store.hiddenCount(), 0);
});
test('added places and favorites show even when the search misses them', () => {
  const store = createStore(memory());
  store.add({ lat: 40.002, lon: -74 }, '', 'key at desk');
  store.set(wc, { favorite: true });
  assert.deepEqual(store.apply([], pos).map((p) => p.name).sort(), ['A', 'My bathroom']);
  assert.equal(store.apply([], { lat: 10, lon: 10 }).length, 0);
});
test('something saved from a map tile carries over to the full result, but not to a neighbour', () => {
  const store = createStore(memory());
  store.set({ ...wc, id: 'tile/toilets@40' }, { favorite: true });
  const [full, other] = store.apply([{ ...wc, lat: 40.0011 }, { ...wc, id: 'node/2', lat: 40.01 }], pos);
  assert.equal(full.favorite, true);
  assert.equal(other.favorite, false);
});
test('two nearby places with full ids are never mixed up', () => {
  const store = createStore(memory());
  store.set(wc, { hidden: true });
  assert.equal(store.apply([{ ...wc, id: 'node/2' }], pos).length, 1);
});
test('damaged or blocked storage does not stop the app', () => {
  for (const bad of ['{', '{"a":1}', '[null,{"place":{}}]']) assert.equal(createStore(memory(bad)).apply([wc], pos).length, 1);
  const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); } };
  const store = createStore(blocked);
  assert.equal(store.set(wc, { favorite: true }), false);
  assert.equal(store.apply([wc], pos)[0].favorite, true);
});

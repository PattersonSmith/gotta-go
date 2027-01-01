import test from 'node:test';
import assert from 'node:assert/strict';
import { createRatings } from '../js/ratings.js';

const config = { url: 'https://db', key: 'k' };
const memory = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test('looks up each shareable place once', async () => {
  const sent = [];
  const r = createRatings(config, { storage: memory(), fetcher: async (_, o) => { sent.push(JSON.parse(o.body).places); return { ok: true, json: async () => [{ place: 'node/1', average: 4.5, count: 2 }] }; } });
  const places = [{ id: 'node/1' }, { id: 'way/2' }, { id: 'mine/3' }, { id: 'tile/x' }];
  assert.equal(await r.load(places), true);
  assert.equal(await r.load(places), false);
  assert.deepEqual(sent, [['node/1', 'way/2']]);
  assert.deepEqual([r.get('node/1'), r.get('way/2')], [{ average: 4.5, count: 2 }, null]);
});
test('a phone keeps the same secret, even after a restart', async () => {
  const storage = memory();
  const secrets = [];
  const fetcher = async (url, o) => { if (url.endsWith('rate_place')) secrets.push(JSON.parse(o.body).secret); return { ok: true, json: async () => [] }; };
  await createRatings(config, { storage, fetcher }).rate('node/1', 3);
  await createRatings(config, { storage, fetcher }).rate('node/2', 4);
  assert.match(secrets[0], /^[0-9a-f-]{36}$/);
  assert.equal(secrets[0], secrets[1]);
});
test('a refused rating is reported', async () => {
  const r = createRatings(config, { storage: memory(), fetcher: async () => ({ ok: false, status: 400 }) });
  await assert.rejects(r.rate('node/1', 3));
});
test('without a database, ratings stay on the phone', async () => {
  const r = createRatings(null, { storage: memory() });
  assert.deepEqual([r.enabled, await r.load([{ id: 'node/1' }]), r.get('node/1')], [false, false, null]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlus, mergeExtra, showCode } from '../js/plus.js';
import { rank } from '../js/places.js';

const memory = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const server = (answers) => { const calls = []; return Object.assign(async (url, o) => { const name = url.split('/').pop(); calls.push([name, JSON.parse(o.body)]); const a = answers[name]; return { ok: !a?.error, status: a?.error ? 400 : 200, text: async () => JSON.stringify(a) }; }, { calls }); };
const config = { url: 'https://db', key: 'k' };
const wc = (id, lat, more) => ({ id, lat, lon: -74, type: 'toilets', kind: 'public', name: id, wheelchair: null, changing: null, hours: null, free: null, terms: null, ...more });
const extra = (id, lat, more) => ({ id, lat, lon: -74, kind: 'nyc', name: id, wheelchair: true, changing: null, hours: '24/7', seasonal: false, note: '', ...more });

test('an official restroom already on the map fills in details instead of doubling up', () => {
  const out = mergeExtra([wc('node/1', 40, { changing: false })], [extra('official/1', 40.0003), extra('official/2', 40.01), extra('spot/1', 40.0001, { kind: 'secret', note: 'Upstairs' })]);
  assert.deepEqual(out.map((p) => p.id), ['node/1', 'official/2', 'spot/1']);
  assert.deepEqual([out[0].wheelchair, out[0].changing, out[0].hours], [true, false, '24/7']);
  assert.deepEqual([out[2].secret, out[2].tip], [true, 'Upstairs']);
});
test('best rated sorts by rank, not distance', () => {
  const list = [wc('a', 40.001, { best: 1 }), wc('b', 40.005, { best: 0 }), wc('c', 40)];
  assert.deepEqual(rank(list, { lat: 40, lon: -74 }, { best: true }, new Date()).match.map((p) => p.id), ['b', 'a']);
});
test('the code is made once, kept, and used for paying', async () => {
  const storage = memory();
  const s = server({ plus: { url: 'https://checkout' } });
  const plus = createPlus(config, { storage, fetcher: s });
  assert.equal(await plus.buy(), 'https://checkout');
  await plus.buy();
  assert.match(plus.code, /^[A-Z2-9]{16}$/);
  assert.equal(s.calls[0][1].code, s.calls[1][1].code);
  assert.equal(plus.member, false, 'starting to pay is not membership');
  assert.equal(createPlus(config, { storage, fetcher: s }).code, plus.code);
});
test('a wrong code does not replace a good one; a right one does', async () => {
  const good = server({ plus_check: { member: true, status: 'active', until: null } });
  const storage = memory();
  const plus = createPlus(config, { storage, fetcher: good });
  await plus.use('abcd-efgh-jklm-npqr');
  assert.equal(showCode(plus.code), 'ABCD-EFGH-JKLM-NPQR');
  const later = createPlus(config, { storage, fetcher: server({ plus_check: { member: false, status: null, until: null } }) });
  assert.equal(await later.use('WRONG'), false);
  assert.equal(later.code, 'ABCDEFGHJKLMNPQR');
});
test('offline members stay members; ended ones do not', async () => {
  const storage = memory();
  await createPlus(config, { storage, fetcher: server({ plus_check: { member: true, status: 'active', until: null } }) }).use('ABCDEFGHJKLMNPQR');
  const offline = createPlus(config, { storage, fetcher: async () => { throw new TypeError('offline'); } });
  await assert.rejects(offline.refresh());
  assert.equal(offline.member, true);
  const ended = createPlus(config, { storage, fetcher: server({ plus_check: { member: false, status: 'ended', until: null } }) });
  assert.equal(await ended.refresh(), false);
});

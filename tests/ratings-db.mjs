// Checks shared ratings and firestore.rules against the local Firestore emulator.
// Run through: npx firebase emulators:exec --only firestore --project demo-gotta-go "node tests/ratings-db.mjs"
import assert from 'node:assert/strict';
import { createRatings } from '../js/ratings.js';

const dbUrl = `http://${process.env.FIRESTORE_EMULATOR_HOST}`;
const projectId = 'demo-gotta-go';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tokenFor = (uid) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, aud: projectId, iss: `https://securetoken.google.com/${projectId}`, iat: 1, exp: 9999999999, firebase: { sign_in_provider: 'anonymous', identities: {} } })}.`;
const phone = (uid) => {
  const saved = {};
  return createRatings({ projectId, apiKey: 'x', dbUrl }, {
    storage: { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } },
    fetcher: async (url, o) => url.includes('signUp')
      ? { ok: true, json: async () => ({ localId: uid, idToken: tokenFor(uid), refreshToken: 'r', expiresIn: '3600' }) }
      : fetch(url, o),
  });
};
const [ann, bo] = [phone('ann'), phone('bo')];
await ann.rate('node/1', 5);
await bo.rate('node/1', 2);
assert.deepEqual(bo.get('node/1'), { average: 3.5, count: 2 });
await bo.rate('node/1', 4); // changing your mind replaces your rating
assert.deepEqual(bo.get('node/1'), { average: 4.5, count: 2 });
const cy = phone('cy');
assert.equal(await cy.load([{ id: 'node/1' }, { id: 'node/2' }, { id: 'mine/3' }]), true);
assert.deepEqual([cy.get('node/1')?.count, cy.get('node/2'), cy.get('mine/3')], [2, null, null]);
await assert.rejects(ann.rate('node/1', 6));
await assert.rejects(ann.rate('node/1', 0));

const write = (id, fields, uid, method = 'PATCH') => fetch(`${dbUrl}/v1/projects/${projectId}/databases/(default)/documents/${id}`, {
  method, headers: { 'content-type': 'application/json', ...(uid && { authorization: `Bearer ${tokenFor(uid)}` }) }, ...(fields && { body: JSON.stringify({ fields }) }) }).then((r) => r.status);
const f = (place, uid, stars, more) => ({ place: { stringValue: place }, uid: { stringValue: uid }, stars: { integerValue: stars }, ...more });
assert.equal(await write('ratings/node-1_ann', f('node-1', 'ann', '1'), 'bo'), 403, "someone else's rating");
assert.equal(await write('ratings/node-9_eve', f('node-9', 'eve', '1')), 403, 'not signed in');
assert.equal(await write('ratings/extra', f('node-9', 'eve', '1'), 'eve'), 403, 'second rating under another id');
assert.equal(await write('ratings/node-9_eve', f('node-9', 'eve', '1', { spam: { stringValue: 'hi' } }), 'eve'), 403, 'extra text');
assert.equal(await write('ratings/node-1_ann', null, 'bo', 'DELETE'), 403, 'deleting');
assert.equal(await write('other/x', f('node-9', 'eve', '1'), 'eve'), 403, 'another collection');
assert.equal(await write('ratings/node-9_eve', f('node-9', 'eve', '1'), 'eve'), 200, 'a proper rating');
console.log('ok   shared ratings and rules');

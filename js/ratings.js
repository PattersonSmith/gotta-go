// Shared "how clean is it" ratings, stored in Firestore. People are signed in anonymously.
const TOKEN = 'gotta-go:rater';
const shareable = (id) => /^(node|way|relation)\/\d+$/.test(id);
const key = (id) => id.replace('/', '-');

export function createRatings(config, { storage, fetcher = (...a) => fetch(...a) }) {
  if (!config) return { enabled: false, shareable: () => false, load: async () => false, get: () => null, rate: async () => {} };
  const auth = config.authUrl ?? 'https://identitytoolkit.googleapis.com';
  const secure = config.tokenUrl ?? 'https://securetoken.googleapis.com';
  const db = `${config.dbUrl ?? 'https://firestore.googleapis.com'}/v1/projects/${config.projectId}/databases/(default)/documents`;
  const known = new Map(); // place id -> { average, count } or null
  let session = null;

  async function call(url, options) {
    const res = await fetcher(url, { ...options, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Ratings returned ${res.status}`);
    return res.json();
  }

  async function signIn() {
    if (session && session.until > Date.now()) return session;
    let refresh = null;
    try { refresh = storage.getItem(TOKEN); } catch { /* storage is off */ }
    let uid, token, next, seconds;
    if (refresh) {
      const r = await call(`${secure}/v1/token?key=${config.apiKey}`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }) });
      ({ user_id: uid, id_token: token, refresh_token: next, expires_in: seconds } = r);
    } else {
      const r = await call(`${auth}/v1/accounts:signUp?key=${config.apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' });
      ({ localId: uid, idToken: token, refreshToken: next, expiresIn: seconds } = r);
    }
    try { storage.setItem(TOKEN, next); } catch { /* signs in again next time */ }
    session = { uid, token, until: Date.now() + (Number(seconds) - 60) * 1000 };
    return session;
  }

  async function fetchFor(ids) {
    const rows = await call(`${db}:runQuery?key=${config.apiKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'ratings' }],
        where: { fieldFilter: { field: { fieldPath: 'place' }, op: 'IN', value: { arrayValue: { values: ids.map((id) => ({ stringValue: key(id) })) } } } },
        limit: 1000,
      } }),
    });
    const sums = new Map(ids.map((id) => [key(id), [0, 0]]));
    for (const { document: d } of rows) {
      const sum = d && sums.get(d.fields.place.stringValue);
      if (sum) { sum[0] += Number(d.fields.stars.integerValue); sum[1]++; }
    }
    for (const id of ids) {
      const [total, count] = sums.get(key(id));
      known.set(id, count ? { average: total / count, count } : null);
    }
  }

  return {
    enabled: true,
    shareable,
    get: (id) => known.get(id) ?? null,
    /** Fetch ratings for the nearest places not looked up yet. True if anything new came in. */
    async load(places) {
      const ids = places.map((p) => p.id).filter((id) => shareable(id) && !known.has(id)).slice(0, 30);
      if (!ids.length) return false;
      await fetchFor(ids);
      return true;
    },
    async rate(id, stars) {
      const { uid, token } = await signIn();
      await call(`${db}/ratings/${key(id)}_${uid}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ fields: { place: { stringValue: key(id) }, uid: { stringValue: uid }, stars: { integerValue: String(stars) } } }),
      });
      await fetchFor([id]).catch(() => {}); // the rating is saved even if the new average can't load
    },
  };
}

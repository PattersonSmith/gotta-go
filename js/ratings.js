// Shared "how clean is it" ratings, kept in Supabase. Nobody signs in: each phone makes up a random
// secret, and the database uses it to allow one rating per phone per place.
const SECRET = 'gotta-go:rater';
const shareable = (id) => /^(node|way|relation|official|spot)\/\d+$/.test(id);

export function createRatings(config, { storage, fetcher = (...a) => fetch(...a) }) {
  if (!config) return { enabled: false, shareable: () => false, load: async () => false, get: () => null, learn() {}, rate: async () => {} };
  const known = new Map(); // place id -> { average, count } or null
  let secret = null;

  async function call(name, body) {
    const res = await fetcher(`${config.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: config.key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`Ratings returned ${res.status}`);
    return res;
  }

  function mySecret() {
    try { secret ??= storage.getItem(SECRET); } catch { /* storage is off */ }
    if (!secret) {
      secret = crypto.randomUUID();
      try { storage.setItem(SECRET, secret); } catch { /* lasts until the app closes */ }
    }
    return secret;
  }

  async function fetchFor(ids) {
    const rows = await (await call('place_ratings', { places: ids })).json();
    for (const id of ids) known.set(id, null);
    for (const r of rows) known.set(r.place, { average: Number(r.average), count: Number(r.count) });
  }

  return {
    enabled: true,
    shareable,
    get: (id) => known.get(id) ?? null,
    learn(rows) { for (const r of rows) known.set(r.place, { average: Number(r.average), count: Number(r.count) }); },
    /** Fetch ratings for the nearest places not looked up yet. True if anything new came in. */
    async load(places) {
      const ids = places.map((p) => p.id).filter((id) => shareable(id) && !known.has(id)).slice(0, 50);
      if (!ids.length) return false;
      await fetchFor(ids);
      return true;
    },
    async rate(id, stars) {
      await call('rate_place', { place: id, secret: mySecret(), stars });
      await fetchFor([id]).catch(() => {}); // the rating is saved even if the new average can't load
    },
  };
}

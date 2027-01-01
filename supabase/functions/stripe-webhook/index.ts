// Stripe calls this when a subscription starts, renews, fails or ends. It keeps the member list up to date.
const EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];

/** Proves the message came from Stripe and is less than five minutes old. */
async function signed(body: string, header: string, secret: string, now: number) {
  const parts = header.split(',').map((p) => p.split('='));
  const time = parts.find(([k]) => k === 't')?.[1];
  if (!time || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, hex] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(hex)) continue;
    const bytes = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, new TextEncoder().encode(`${time}.${body}`))) return true;
  }
  return false;
}

export async function handle(req: Request, env: (name: string) => string | undefined, fetcher: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  const [key, secret] = [env('STRIPE_SECRET_KEY'), env('STRIPE_WEBHOOK_SECRET')];
  if (!key || !secret) return new Response('Not set up', { status: 503 });
  const body = await req.text();
  if (!(await signed(body, req.headers.get('stripe-signature') ?? '', secret, now))) return new Response('Bad signature', { status: 400 });

  const event = JSON.parse(body);
  if (!EVENTS.includes(event.type)) return new Response('Ignored');
  const object = event.data.object;
  const id = event.type === 'checkout.session.completed' ? object.subscription : object.id;
  if (!id) return new Response('Ignored');

  // Messages can arrive late or out of order, so ask Stripe how things stand now.
  const res = await fetcher(`https://api.stripe.com/v1/subscriptions/${id}`, { headers: { authorization: `Bearer ${key}`, 'stripe-version': '2024-06-20' } });
  if (!res.ok) return new Response('Stripe is unavailable', { status: 502 }); // Stripe will try again
  const sub = await res.json();
  if (!/^[0-9a-f]{64}$/.test(sub.metadata?.pass ?? '')) return new Response('Not a Plus subscription');

  const status = ['active', 'trialing'].includes(sub.status) ? 'active' : sub.status === 'past_due' ? 'past_due' : 'ended';
  const service = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY');
  const saved = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/plus_set_member`, {
    method: 'POST',
    headers: { apikey: service, 'content-type': 'application/json' },
    body: JSON.stringify({ pass: sub.metadata.pass, status, customer: sub.customer, subscription: sub.id, paid_until: new Date(sub.current_period_end * 1000).toISOString() }),
  });
  if (!saved.ok) { console.error('Could not save member', saved.status, await saved.text()); return new Response('Could not save', { status: 500 }); }
  return new Response('Saved');
}

// deno-lint-ignore no-explicit-any
const runtime = (globalThis as any).Deno;
if (runtime) runtime.serve((req: Request) => handle(req, (name) => runtime.env.get(name)));

// Starts a Plus checkout, and opens the page where members manage or cancel.
const PRICE = { cents: 599, name: 'Gotta Go Plus' };
const HOME = 'https://pattersonsmith.github.io/gotta-go/';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, content-type, authorization', 'access-control-allow-methods': 'POST' };
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

/** The member's code never leaves this function; only its hash goes to Stripe. Matches private.pass_of in the database. */
async function passOf(code: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// deno-lint-ignore no-explicit-any
export async function handle(req: Request, env: (name: string) => string | undefined, fetcher: typeof fetch = fetch): Promise<any> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  const key = env('STRIPE_SECRET_KEY');
  if (!key) return reply(503, { error: 'not_ready' });
  // A safety catch: real money only moves once PLUS_LIVE=yes is set on purpose.
  if (!/^(sk|rk)_test_/.test(key) && env('PLUS_LIVE') !== 'yes') return reply(503, { error: 'not_ready' });
  const home = env('APP_URL') ?? HOME;

  const { action, code } = await req.json().catch(() => ({}));
  if (typeof code !== 'string' || code.replace(/[^A-Za-z0-9]/g, '').length < 16 || code.length > 40) return reply(400, { error: 'code' });

  const stripe = async (path: string, form: Record<string, string>) => {
    const res = await fetcher(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'stripe-version': '2024-06-20', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`Stripe ${path}: ${body.error?.message}`);
    return body;
  };
  const database = async (name: string) => {
    const secret = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY');
    const res = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: secret, 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    });
    if (!res.ok) throw new Error(`Database ${name}: ${res.status}`);
    return res.json();
  };

  try {
    if (action === 'checkout') {
      if ((await database('plus_check')).member) return reply(409, { error: 'already_member' });
      const pass = await passOf(code);
      const session = await stripe('checkout/sessions', {
        mode: 'subscription',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(PRICE.cents),
        'line_items[0][price_data][recurring][interval]': 'month',
        'line_items[0][price_data][product_data][name]': PRICE.name,
        'subscription_data[metadata][pass]': pass,
        success_url: `${home}?plus=thanks`,
        cancel_url: `${home}?plus=back`,
      });
      return reply(200, { url: session.url });
    }
    if (action === 'manage') {
      const customer = await database('plus_customer');
      if (!customer) return reply(404, { error: 'no_subscription' });
      const session = await stripe('billing_portal/sessions', { customer, return_url: home });
      return reply(200, { url: session.url });
    }
    return reply(400, { error: 'action' });
  } catch (e) {
    console.error(e);
    return reply(502, { error: 'payment_service' });
  }
}

// deno-lint-ignore no-explicit-any
const runtime = (globalThis as any).Deno;
if (runtime) runtime.serve((req: Request) => handle(req, (name) => runtime.env.get(name)));

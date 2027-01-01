import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { handle as plus } from '../supabase/functions/plus/index.ts';
import { handle as webhook } from '../supabase/functions/stripe-webhook/index.ts';

const vars = (extra = {}) => { const v = { STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'whsec', SUPABASE_URL: 'https://db', SUPABASE_SECRET_KEYS: '{"default":"s"}', ...extra }; return (n) => v[n]; };
const code = 'ABCD-EFGH-JKLM-NPQR';
const pass = createHash('sha256').update('ABCDEFGHJKLMNPQR').digest('hex');
const post = (body) => new Request('https://f', { method: 'POST', body: JSON.stringify(body) });
const fake = (answers, calls = []) => Object.assign(async (url, o = {}) => {
  calls.push({ url, o });
  const hit = Object.entries(answers).find(([k]) => url.includes(k));
  return Response.json(hit ? hit[1] : { error: { message: 'unexpected' } }, { status: hit ? 200 : 500 });
}, { calls });

test('checkout asks for $5.99 a month and sends Stripe only the hash', async () => {
  const f = fake({ plus_check: { member: false }, 'checkout/sessions': { url: 'https://checkout.stripe.com/x' } });
  const res = await plus(post({ action: 'checkout', code }), vars(), f);
  assert.deepEqual([res.status, (await res.json()).url], [200, 'https://checkout.stripe.com/x']);
  const sent = new URLSearchParams(f.calls[1].o.body);
  assert.equal(sent.get('line_items[0][price_data][unit_amount]'), '599');
  assert.equal(sent.get('line_items[0][price_data][recurring][interval]'), 'month');
  assert.equal(sent.get('subscription_data[metadata][pass]'), pass);
  assert.ok(!f.calls[1].o.body.includes('ABCD'));
});
test('a member is not charged twice', async () => {
  const f = fake({ plus_check: { member: true } });
  assert.equal((await plus(post({ action: 'checkout', code }), vars(), f)).status, 409);
  assert.equal(f.calls.length, 1);
});
test('no key, or a live key before launch, sells nothing', async () => {
  for (const key of [undefined, 'sk_live_1', 'rk_live_1']) {
    const f = fake({});
    assert.equal((await plus(post({ action: 'checkout', code }), vars({ STRIPE_SECRET_KEY: key }), f)).status, 503);
    assert.equal(f.calls.length, 0);
  }
  const f = fake({ plus_check: { member: false }, 'checkout/sessions': { url: 'u' } });
  assert.equal((await plus(post({ action: 'checkout', code }), vars({ STRIPE_SECRET_KEY: 'sk_live_1', PLUS_LIVE: 'yes' }), f)).status, 200);
});
test('bad requests and outages are refused cleanly', async () => {
  assert.equal((await plus(post({ action: 'checkout', code: 'short' }), vars(), fake({}))).status, 400);
  assert.equal((await plus(new Request('https://f', { method: 'POST', body: '{' }), vars(), fake({}))).status, 400);
  assert.equal((await plus(post({ action: 'checkout', code }), vars(), fake({}))).status, 502);
  assert.equal((await plus(post({ action: 'manage', code }), vars(), fake({ plus_customer: null }))).status, 404);
});
test('members can open the cancel page', async () => {
  const f = fake({ plus_customer: 'cus_1', 'billing_portal/sessions': { url: 'https://billing.stripe.com/x' } });
  assert.equal((await (await plus(post({ action: 'manage', code }), vars(), f)).json()).url, 'https://billing.stripe.com/x');
  assert.equal(new URLSearchParams(f.calls[1].o.body).get('customer'), 'cus_1');
});

const now = 1800000000000;
const event = (type, object, { secret = 'whsec', at = now / 1000 } = {}) => {
  const body = JSON.stringify({ type, data: { object } });
  return new Request('https://f', { method: 'POST', body, headers: { 'stripe-signature': `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${body}`).digest('hex')}` } });
};
const sub = (status, metadata = { pass }) => ({ id: 'sub_1', status, customer: 'cus_1', metadata, current_period_end: 1802592000 });

test('paying makes you a member, and failing or cancelling is followed', async () => {
  for (const [stripe, ours] of [['active', 'active'], ['trialing', 'active'], ['past_due', 'past_due'], ['canceled', 'ended'], ['unpaid', 'ended'], ['incomplete', 'ended']]) {
    const f = fake({ 'subscriptions/sub_1': sub(stripe), plus_set_member: {} });
    const res = await webhook(event('checkout.session.completed', { id: 'cs', subscription: 'sub_1' }), vars(), f, now);
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(f.calls[1].o.body), { pass, status: ours, customer: 'cus_1', subscription: 'sub_1', paid_until: '2027-02-14T08:00:00.000Z' });
  }
});
test('forged, old or unsigned messages change nothing', async () => {
  for (const req of [event('customer.subscription.updated', { id: 'sub_1' }, { secret: 'guess' }), event('customer.subscription.updated', { id: 'sub_1' }, { at: now / 1000 - 600 }), new Request('https://f', { method: 'POST', body: '{}' })]) {
    const f = fake({});
    assert.equal((await webhook(req, vars(), f, now)).status, 400);
    assert.equal(f.calls.length, 0);
  }
});
test('unrelated messages are ignored, and a failed save makes Stripe retry', async () => {
  assert.equal((await webhook(event('invoice.paid', { id: 'in' }), vars(), fake({}), now)).status, 200);
  const other = fake({ 'subscriptions/sub_1': sub('active', {}) });
  assert.equal((await webhook(event('customer.subscription.updated', { id: 'sub_1' }), vars(), other, now)).status, 200);
  assert.equal(other.calls.length, 1);
  assert.equal((await webhook(event('customer.subscription.updated', { id: 'sub_1' }), vars(), fake({ 'subscriptions/sub_1': sub('active') }), now)).status, 500);
});

// Drives the app in a phone-sized browser with simulated GPS and search replies. Needs Playwright.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(import.meta.dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
  try {
    const data = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain' }).end(data);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const url = () => `http://localhost:${server.address().port}/`;

const HOME = { latitude: 40, longitude: -74 };
const node = (id, tags, north) => ({ type: 'node', id, lat: 40 + north, lon: -74, tags });
const PLACES = [
  node(1, { amenity: 'toilets', fee: 'no' }, 0.002),
  node(2, { amenity: 'cafe', name: '<img src=x onerror=alert(1)>' }, 0.004),
  node(3, { amenity: 'toilets', name: 'Far One', wheelchair: 'yes' }, 0.006),
  node(4, { amenity: 'fuel' }, 0.007), node(5, { amenity: 'fuel' }, 0.008),
];

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
async function open({ gps = true, reply, sw = 'block' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, geolocation: HOME, permissions: gps ? ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'] : [], serviceWorkers: sw, locale: 'en-GB' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sent = [];
  await ctx.route(/^https:/, (route) => {
    if (!route.request().url().includes('/api/interpreter')) return route.abort();
    sent.push(new URLSearchParams(route.request().postData()).get('data'));
    return reply ? reply(route) : route.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(url());
  return { ctx, page, errors, sent };
}

const checks = {
  async 'finds, filters, guides with a compass, arrives'() {
    const { ctx, page, errors, sent } = await open();
    await page.click('#start');
    await page.waitForSelector('.card');
    assert.equal(await page.textContent('.card h2'), 'Public restroom');
    assert.match(sent[0], /40\.000,-74\.000/);
    assert.equal(await page.locator('.row').count(), 5);
    assert.equal(await page.locator('.row img').count(), 0, 'names from the map must not become markup');

    await page.evaluate(() => [...document.querySelectorAll('#filters button')].find((b) => b.textContent.startsWith('Wheelchair')).click());
    assert.equal(await page.textContent('.card h2'), 'Far One');
    assert.match(await page.textContent('#list'), /Not confirmed/);
    await page.evaluate(() => document.querySelector('#filters [aria-pressed=true]').click());

    await page.click('text=Take me there');
    assert.match(await page.textContent('#guide-hint'), /Head north/);
    assert.match(await page.getAttribute('#maps a', 'href'), /destination=40\.002,-74/);
    await page.evaluate(() => dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 270, absolute: true }))); // facing east
    assert.equal(await page.textContent('#guide-hint'), 'Turn left');
    await ctx.setGeolocation({ latitude: 40.001, longitude: -74 });
    await page.waitForFunction(() => document.querySelector('#guide-distance').textContent === '110 m');
    await ctx.setGeolocation({ latitude: 40.00195, longitude: -74 });
    await page.waitForSelector('#arrived:not([hidden])');
    await page.click('#done');
    await page.waitForSelector('.card');
    assert.deepEqual(errors, []);
  },
  async 'location denied explains the fix'() {
    const { page, errors } = await open({ gps: false });
    await page.click('#start');
    await page.waitForSelector('text=Location is turned off');
    await page.waitForSelector('text=Try again');
    assert.deepEqual(errors, []);
  },
  async 'failed search can be retried'() {
    let fail = true;
    const { page } = await open({ reply: (r) => (fail ? r.abort() : r.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } })) });
    await page.click('#start');
    await page.waitForSelector("text=The search didn't go through");
    fail = false;
    await page.click('button:has-text("Try again")');
    await page.waitForSelector('.card');
  },
  async 'empty area says so'() {
    const { page } = await open({ reply: (r) => r.fulfill({ json: { elements: [] }, headers: { 'access-control-allow-origin': '*' } }) });
    await page.click('#start');
    await page.waitForSelector('text=No bathrooms on the map here');
  },
  async 'opens from the phone with no connection, and skips the welcome'() {
    const { ctx, page } = await open({ sw: 'allow' });
    await page.click('#start');
    await page.waitForSelector('.card');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => document.body.dataset.view === 'results' || document.body.dataset.view === 'error');
  },
};
const results = await Promise.allSettled(Object.entries(checks).map(([, run]) => run()));
results.forEach((r, i) => console.log(r.status === 'fulfilled' ? 'ok  ' : 'FAIL', Object.keys(checks)[i], r.reason?.message ?? ''));
await browser.close();
server.close();
process.exitCode = results.some((r) => r.status === 'rejected') ? 1 : 0;

// Opens the app in a phone-sized browser with simulated GPS, map and search replies. Needs Playwright.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { feature, tile } from './tile-maker.mjs';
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
export const url = () => `http://localhost:${server.address().port}/`;

const HOME = { latitude: 40, longitude: -74 };
const node = (id, tags, north) => ({ type: 'node', id, lat: 40 + north, lon: -74, tags });
export const PLACES = [
  node(1, { amenity: 'toilets', fee: 'no' }, 0.002),
  node(2, { amenity: 'cafe', name: '<img src=x onerror=alert(1)>' }, 0.004),
  node(3, { amenity: 'toilets', name: 'Far One', wheelchair: 'yes' }, 0.006),
  node(4, { amenity: 'fuel' }, 0.007), node(5, { amenity: 'fuel' }, 0.008),
];

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
export async function open({ gps = true, reply, sw = 'block', size = [390, 760], map = false, rate, iphone = false, path = '', plus } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: size[0] < 760, ...(iphone && { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' }), geolocation: HOME, permissions: gps ? ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'] : [], serviceWorkers: sw, locale: 'en-GB' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sent = [];
  await ctx.route(/^https:/, (route) => {
    if (route.request().url().includes('/rpc/place_ratings')) return route.fulfill({ json: [{ place: 'node/3', average: 4.25, count: 8 }], headers: { 'access-control-allow-origin': '*' } });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rate && route.request().url().includes('/rpc/rate_place')) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      rate.push(route.request().postDataJSON());
      return route.fulfill({ status: 204, headers: cors });
    }
    const called = plus && /\/(plus_\w+|emergency_places|functions\/v1\/plus)$/.exec(route.request().url())?.[1];
    if (called) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const answer = plus(called.split('/').pop(), route.request().postDataJSON());
      return route.fulfill({ status: answer?.body ? answer.status : 200, json: answer?.body ?? answer ?? null, headers: cors });
    }
    if (map && route.request().url().endsWith('/planet')) return route.fulfill({ json: { tiles: ['https://tiles.test/{z}/{x}/{y}'] }, headers: cors });
    if (map && route.request().url().startsWith('https://tiles.test/')) {
      const [x, y] = route.request().url().split('/').slice(-2).map(Number);
      return route.fulfill({ body: Buffer.from(tile(feature((x * 20000 + y) * 10 + 1, 2048, 2048))), headers: cors });
    }
    if (!route.request().url().includes('/api/interpreter')) return route.abort();
    sent.push(new URLSearchParams(route.request().postData()).get('data'));
    return reply ? reply(route) : route.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(url() + path);
  return { ctx, page, errors, sent };
}

/** Run the checks side by side and report. */
export async function run(checks) {
  const results = await Promise.allSettled(Object.values(checks).map((check) => check()));
  results.forEach((r, i) => console.log(r.status === 'fulfilled' ? 'ok  ' : 'FAIL', Object.keys(checks)[i], r.reason?.message ?? ''));
  await browser.close();
  server.close();
  process.exitCode = results.some((r) => r.status === 'rejected') ? 1 : 0;
}

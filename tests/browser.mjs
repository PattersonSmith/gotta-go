// Whole journeys through the app.
import assert from 'node:assert/strict';
import { open, PLACES, run, url } from './phone.mjs';

const checks = {
  async 'finds, filters, guides with a compass, arrives'() {
    const { ctx, page, errors, sent } = await open();
    await page.click('#start');
    await page.waitForSelector('.card');
    assert.equal(await page.textContent('.card h2'), 'Public restroom');
    assert.match(sent[0], /amenity=toilets\]\(39\.9730,-74\.0352,40\.0270,-73\.9648\)/);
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
  async 'favorites, notes, hiding and added places are remembered'() {
    const { page, errors } = await open();
    await page.click('#start');
    await page.click('.tools button:nth-child(1)');
    await page.click('.tools button:nth-child(2)');
    await page.fill('#ask-note', 'Code <b>1234</b>');
    await page.click('#ask .go');
    await page.waitForFunction(() => document.querySelector('#hero .mine')?.textContent === 'Code <b>1234</b>');
    await page.click('.tools button:nth-child(3)');
    await page.waitForSelector('text=Everyone using the app sees the average');
    await page.click('.stars button:nth-child(2)');
    await page.waitForSelector("text=it couldn't be shared"); // the database is unreachable in this test
    await page.waitForSelector('text=You rated it 2 of 5 clean');
    assert.match(await page.textContent('#list'), /4\.3 clean/);
    await page.evaluate(() => document.querySelectorAll('.row')[1].click());
    await page.click('.tools button:nth-child(4)');
    await page.waitForFunction(() => document.querySelectorAll('.row').length === 4);
    await page.click('#add');
    await page.click('text=This is the spot');
    await page.fill('#ask-name', 'My gym');
    await page.click('#ask .go');
    await page.waitForFunction(() => document.querySelector('.card h2')?.textContent === 'My gym');
    const spot = await page.evaluate(() => JSON.parse(localStorage.getItem('gotta-go:places')).find((e) => e.place.mine).place);
    assert.ok(Math.abs(spot.lat - 40) < 0.0001 && Math.abs(spot.lon + 74) < 0.0001, `pin landed at ${spot.lat}, ${spot.lon}`);
    await page.reload();
    await page.click('#start');
    await page.waitForSelector('.card');
    const list = await page.textContent('#list');
    assert.match(list, /My gym/);
    assert.match(list, /Show 1 hidden/);
    await page.evaluate(() => document.querySelectorAll('#filters button')[1].click());
    assert.equal(await page.locator('.row').count(), 1);
    assert.equal(await page.textContent('.card h2'), 'Public restroom');
    assert.deepEqual(errors, []);
  },
  async 'every open starts at the home screen, but a quick switch does not'() {
    const { ctx, page, errors } = await open();
    const away = (minutes) => page.evaluate((m) => {
      const now = Date.now;
      const show = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
      show('hidden');
      Date.now = () => now() + m * 60000;
      show('visible');
      Date.now = now;
      return document.body.dataset.view;
    }, minutes);
    await page.click('#start');
    await page.waitForSelector('.card');
    assert.equal(await away(1), 'results');
    assert.equal(await away(6), 'welcome');
    await ctx.setGeolocation({ latitude: 40.005, longitude: -74 });
    await page.click('#start');
    await page.waitForFunction(() => document.querySelector('.card h2')?.textContent === 'Far One'); // searched from the new spot
    await page.click('text=Take me there');
    assert.equal(await away(30), 'results', 'directions keep going');
    assert.equal(await page.evaluate(() => document.querySelector('#guide').open), true);
    await page.reload();
    assert.equal(await page.evaluate(() => document.body.dataset.view), 'welcome');
    assert.deepEqual(errors, []);
  },
  async 'emergency goes straight to directions, and can skip to the next'() {
    const { page, errors } = await open();
    await page.click('#start-now');
    await page.waitForSelector('#guide[open]');
    assert.equal(await page.textContent('#guide-name'), 'Public restroom');
    await page.click('#guide-next');
    assert.match(await page.textContent('#guide-name'), /img/);
    await page.goto(url() + '?now');
    await page.waitForSelector('#guide[open]');
    assert.deepEqual(errors, []);
  },
  async 'opens from the phone with no connection'() {
    const { ctx, page } = await open({ sw: 'allow' });
    await page.click('#start');
    await page.waitForSelector('.card');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await ctx.setOffline(true);
    await page.reload();
    await page.click('#start');
    await page.waitForFunction(() => document.body.dataset.view === 'results' || document.body.dataset.view === 'error');
  },
};
await run(checks);

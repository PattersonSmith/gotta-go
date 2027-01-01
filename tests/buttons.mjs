// Presses every button with a finger (or mouse) and checks what it did.
// A press fails if the button is off screen, too small, or covered by something else.
import assert from 'node:assert/strict';
import { open, PLACES, run } from './phone.mjs';

const text = (page, sel) => page.locator(sel).first().textContent();
const until = (page, fn, arg, why) => page.waitForFunction(fn, arg, { timeout: 5000 }).catch(() => { throw new Error(`Nothing happened: ${why}`); });
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('gotta-go:places') ?? '[]'));

async function press(page, target, { anySize = false } = {}) {
  const b = typeof target === 'string' ? page.locator(target).first() : target;
  await b.waitFor({ timeout: 5000 });
  await page.waitForTimeout(250);
  let was = ''; // let it stop moving
  for (let still = 0, i = 0; still < 3 && i < 60; i++) {
    const box = JSON.stringify(await b.boundingBox());
    still = box === was ? still + 1 : 0;
    was = box;
    await page.waitForTimeout(80);
  }
  const r = await b.evaluate((el) => {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const { left, top, width, height } = el.getBoundingClientRect();
    const spots = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5]].map(([x, y]) => [left + width * x, top + height * y]);
    const blocked = spots.map(([x, y]) => document.elementFromPoint(x, y)).find((hit) => !el.contains(hit));
    return { x: spots[0][0], y: spots[0][1], width, height, blocked: blocked === undefined ? '' : blocked ? blocked.id || blocked.className || blocked.tagName : 'the edge of the screen' };
  });
  const name = typeof target === 'string' ? target : await b.textContent();
  assert.equal(String(r.blocked), '', `${name} is covered by ${r.blocked}`);
  if (!anySize) assert.ok(r.width >= 44 && r.height >= 44, `${name} is small: ${r.width.toFixed()}x${r.height.toFixed()}`);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(r.x, r.y);
  else await page.mouse.click(r.x, r.y);
}
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function everything(size) {
  const rate = [];
  const { ctx, page, errors } = await open({ size, rate });
  const phone = size[0] < 760;
  await press(page, '#start');
  await page.waitForSelector('.card');

  // Under the main button
  await press(page, button(page, 'Favorite'));
  await until(page, () => document.querySelector('.tools .on'), null, 'Favorite');
  await press(page, button(page, 'Favorite'));
  await until(page, () => !document.querySelector('.tools .on'), null, 'Favorite off');
  await press(page, button(page, 'Favorite'));
  await press(page, button(page, 'Note'));
  await press(page, '#ask .plain');
  await until(page, () => !document.querySelector('#ask').open, null, 'Cancel note');
  await press(page, button(page, 'Note'));
  await page.fill('#ask-note', 'Code 9');
  await press(page, '#ask .go');
  await until(page, () => document.querySelector('#hero .mine')?.textContent === 'Code 9', null, 'Save note');
  await press(page, button(page, 'Rate'));
  await press(page, '#ask .plain');
  for (let stars = 1; stars <= 5; stars++) {
    await press(page, button(page, 'Rate'));
    await press(page, `.stars button:nth-child(${stars})`);
    await until(page, () => !document.querySelector('#ask').open, null, 'star');
  }
  await until(page, () => /shared/.test(document.querySelector('#toast').textContent), null, 'rating');
  assert.deepEqual(rate.map((r) => r.stars), [1, 2, 3, 4, 5]);
  const first = await text(page, '.card h2');
  await press(page, button(page, 'Hide'));
  await until(page, (n) => document.querySelector('.card h2').textContent !== n, first, 'Hide');
  await press(page, '#toast button');
  await until(page, (n) => document.querySelector('.card h2').textContent === n, first, 'Undo hide');

  // List: open, pick a row, go back, show hidden
  if (phone) {
    await press(page, '#grip', { anySize: true });
    await until(page, () => document.body.hasAttribute('data-open'), null, 'open list');
    await press(page, '#grip', { anySize: true });
    await until(page, () => !document.body.hasAttribute('data-open'), null, 'close list');
    await press(page, '#grip', { anySize: true });
  }
  await press(page, page.locator('.row').nth(2));
  await until(page, () => document.querySelector('.card h2').textContent === 'Far One' && !document.body.hasAttribute('data-open'), null, 'pick a row');
  await press(page, button(page, 'Back to the nearest'));
  await until(page, (n) => document.querySelector('.card h2').textContent === n, first, 'Back to the nearest');
  await press(page, button(page, 'Hide'));
  if (phone) await press(page, '#grip', { anySize: true });
  if (phone) assert.ok(await page.evaluate(() => document.querySelector('#list').clientHeight > 3 * 68), 'the open list has room for a few places');
  await press(page, button(page, 'Show 1 hidden'));
  await until(page, () => document.querySelectorAll('.row').length === 5, null, 'Show hidden');
  if (phone) await press(page, '#grip', { anySize: true });

  // Filters, each on then off
  await page.waitForTimeout(600);
  const tucked = phone && await page.evaluate(() => document.querySelector('#filters').getBoundingClientRect().bottom > innerHeight);
  assert.ok(!tucked || size[1] < 600, 'filters should be in view without opening the list');
  if (tucked) await press(page, '#grip', { anySize: true });
  for (const [name, top] of [['Favorites', first], ['Public only', first], ['Open now', first], ['Free', first], ['Wheelchair accessible', 'Far One'], ['Baby changing', first]]) {
    await press(page, button(page, name));
    await until(page, () => document.querySelector('#filters [aria-pressed=true]'), null, name);
    assert.equal(await text(page, '.card h2'), top, name);
    await press(page, button(page, name));
    await until(page, () => !document.querySelector('#filters [aria-pressed=true]'), null, `${name} off`);
  }
  if (tucked) await press(page, '#grip', { anySize: true });
  await press(page, button(page, 'Favorite'));
  if (tucked) await press(page, '#grip', { anySize: true });
  await press(page, button(page, 'Favorites'));
  await press(page, button(page, 'Clear filters'));
  await until(page, () => document.querySelector('.card') && !document.querySelector('#filters [aria-pressed=true]'), null, 'Clear filters');
  if (tucked) await press(page, '#grip', { anySize: true });

  // Plus, as someone who hasn't joined
  if (tucked) await press(page, '#grip', { anySize: true });
  await press(page, button(page, 'Best rated, part of Plus'));
  await until(page, () => document.querySelector('#plus').open, null, 'locked filter');
  await press(page, '#plus .round');
  if (tucked) await press(page, '#grip', { anySize: true });
  await press(page, '#plus-open');
  await until(page, () => document.querySelector('#plus').open, null, 'Plus');
  await press(page, '#plus .round');
  await until(page, () => !document.querySelector('#plus').open, null, 'Close Plus');

  // Map
  await page.waitForTimeout(900);
  await page.evaluate(() => [...document.querySelectorAll('.pin:not(.chosen):not(.off)')].find((el) => {
    const r = el.getBoundingClientRect();
    return [0.15, 0.5, 0.85].every((x) => el.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)));
  })?.classList.add('clear')); // some sample pins overlap; take one that doesn't
  await press(page, page.locator('.pin.clear'), { anySize: true });
  await until(page, (n) => document.querySelector('.card h2').textContent !== n, first, 'tap a pin');
  await press(page, '.pin.chosen', { anySize: true });
  await press(page, '#recenter');
  await until(page, () => { const r = document.querySelector('.me').getBoundingClientRect(); return innerWidth > 760 || Math.abs(r.left + r.width / 2 - innerWidth / 2) < 3; }, null, 'Show my location');
  await press(page, '#add');
  await press(page, button(page, 'Cancel'));
  await until(page, () => document.querySelector('.card'), null, 'Cancel adding');
  await press(page, '#add');
  await press(page, button(page, 'This is the spot'));
  await press(page, '#ask .plain');
  await press(page, button(page, 'This is the spot'));
  await page.fill('#ask-name', 'Gym');
  await page.keyboard.press('Enter');
  await until(page, () => document.querySelector('.card h2')?.textContent === 'Gym', null, 'Add bathroom');
  await press(page, button(page, 'Delete'));
  await until(page, () => document.querySelector('.card h2').textContent !== 'Gym', null, 'Delete');
  await press(page, '#toast button');
  await until(page, () => document.querySelector('.card h2').textContent === 'Gym', null, 'Undo delete');
  await press(page, button(page, 'Delete'));

  // Directions
  await press(page, button(page, 'Take me there'));
  await until(page, () => document.querySelector('#guide').open, null, 'Take me there');
  assert.match(await page.getAttribute('#maps a', 'href'), /^https:\/\/www\.google\.com\/maps\/dir\/.*destination=40\.002,-74/);
  const popup = ctx.waitForEvent('page', { timeout: 5000 });
  await press(page, '#maps a');
  await (await popup).close();
  await press(page, '#guide-close');
  await until(page, () => !document.querySelector('#guide').open, null, 'Stop');
  await press(page, '#emergency');
  await until(page, () => document.querySelector('#guide').open, null, 'Emergency');
  const went = await text(page, '#guide-name');
  await press(page, '#guide-next');
  await until(page, (n) => document.querySelector('#guide-name').textContent !== n, went, 'Next nearest');
  await ctx.setGeolocation({ latitude: 40.004, longitude: -74 });
  await press(page, '#done');
  await until(page, () => !document.querySelector('#guide').open && document.querySelector('.card'), null, 'Done');
  assert.equal((await saved(page)).filter((e) => !e.hidden).length, 1); // the note and rating
  assert.deepEqual(errors, []);
}

await run({
  'every button, big phone': () => everything([430, 850]),
  'every button, ordinary phone': () => everything([390, 664]),
  'every button, small phone': () => everything([375, 553]),
  'every button, computer': () => everything([1200, 800]),
  async 'iPhone: compass permission, Apple Maps, tap the arrow to try again'() {
    const { page, errors } = await open({ iphone: true });
    await page.evaluate(() => { let n = 0; window.DeviceOrientationEvent.requestPermission = async () => (n++ ? 'granted' : 'denied'); });
    await press(page, '#start');
    await press(page, button(page, 'Take me there'));
    await until(page, () => /Tap the arrow/.test(document.querySelector('#guide-hint').textContent), null, 'arrow hint');
    await press(page, '#dial');
    await until(page, () => !/Tap the arrow/.test(document.querySelector('#guide-hint').textContent), null, 'tap the arrow');
    await page.evaluate(() => { const e = new Event('deviceorientation'); e.webkitCompassHeading = 90; dispatchEvent(e); });
    assert.equal(await text(page, '#guide-hint'), 'Turn left');
    assert.match(await page.getAttribute('#maps a', 'href'), /^https:\/\/maps\.apple\.com\/\?daddr=40\.002,-74&dirflg=w$/);
    assert.equal(await page.locator('#maps a').count(), 2);
    assert.deepEqual(errors, []);
  },
  async 'details arriving late do not interrupt adding a bathroom'() {
    let answer;
    const gate = new Promise((r) => { answer = r; });
    const { page, errors } = await open({ map: true, reply: async (r) => { await gate; return r.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } }).catch(() => {}); } });
    await press(page, '#start');
    await page.waitForSelector('text=Still checking hours');
    await press(page, '#add');
    answer();
    await page.waitForTimeout(1000);
    assert.equal(await text(page, '#hero h2'), 'Where is it?');
    await press(page, button(page, 'Cancel'));
    await until(page, () => document.querySelector('.card h2')?.textContent === 'Public restroom', null, 'details shown afterwards');
    assert.deepEqual(errors, []);
  },
  async 'a button still works if the screen refreshes under your finger'() {
    let answer;
    const gate = new Promise((r) => { answer = r; });
    const { page } = await open({ map: true, reply: async (r) => { await gate; return r.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } }).catch(() => {}); } });
    await press(page, '#start');
    await page.waitForSelector('text=Still checking hours');
    await page.waitForTimeout(800);
    const box = await button(page, 'Take me there').boundingBox();
    await page.mouse.move(box.x + 50, box.y + 30);
    await page.mouse.down();
    answer();
    await page.waitForTimeout(800);
    await page.mouse.up();
    await until(page, () => document.querySelector('#guide').open, null, 'Take me there');
  },
  async 'Try again buttons'() {
    let fail = true;
    const answer = (r) => (fail ? r.abort() : r.fulfill({ json: { elements: PLACES }, headers: { 'access-control-allow-origin': '*' } }));
    const a = await open({ reply: answer, map: true });
    await press(a.page, '#start');
    await a.page.waitForSelector("text=Couldn't check hours", { timeout: 15000 });
    fail = false;
    await press(a.page, '.basic button');
    await until(a.page, () => !document.querySelector('.basic') && document.querySelector('.card h2').textContent === 'Public restroom', null, 'Try again for details');
    const b = await open({ gps: false });
    await press(b.page, '#start');
    await b.page.waitForSelector('text=Location is turned off');
    await b.ctx.grantPermissions(['geolocation']);
    await press(b.page, button(b.page, 'Try again'));
    await b.page.waitForSelector('.card');
  },
  async 'Plus: joining, and being told when it is not for sale'() {
    let paid = false;
    const calls = [];
    const { page, errors } = await open({ plus: (name, body) => {
      calls.push([name, body]);
      if (name === 'plus') return paid === null ? { url: `${new URL(page.url()).origin}/?plus=thanks` } : { status: 503, body: { error: 'not_ready' } };
      if (name === 'plus_check') return { member: paid === null, status: 'active', until: null };
      return [];
    } });
    await press(page, '#welcome-plus');
    assert.match(await page.textContent('#plus .terms'), /\$5\.99 is charged every month until you cancel/);
    await press(page, '#plus .go');
    await page.waitForSelector("text=Plus isn't for sale yet");
    paid = null; // from here on, paying works
    await press(page, '#plus .go');
    await page.waitForSelector("text=You're in Plus", { timeout: 10000 });
    const sent = calls.find(([n]) => n === 'plus')[1].code;
    assert.equal((await page.textContent('#plus .code')).replaceAll('-', ''), sent);
    assert.equal(new URL(page.url()).search, '');
    assert.deepEqual(errors, []);
  },
  async 'Plus: every member button'() {
    const calls = [];
    const spots = [{ id: 'spot/7', kind: 'secret', name: 'Hidden loo', lat: 40.0008, lon: -74, wheelchair: null, changing: null, hours: null, seasonal: false, note: 'Upstairs' }];
    const { page, errors } = await open({ map: true, plus: (name, body) => {
      calls.push([name, body]);
      if (name === 'plus_check') return { member: body.code.replaceAll('-', '').toUpperCase() === 'GOODGOODGOODGOOD', status: 'active', until: null };
      if (name === 'plus_best') return [{ place: 'node/3', average: 4.25, count: 8 }];
      if (name === 'plus') return { url: 'about:blank#manage' };
      return name === 'plus_places' ? spots : name === 'emergency_places' ? [] : null;
    } });
    const made = (name) => calls.filter(([n]) => n === name).length;
    await press(page, '#welcome-plus');
    await press(page, button(page, 'I have a code'));
    await page.fill('#ask-code', 'nope');
    await press(page, '#ask .go');
    await page.waitForSelector("text=That code isn't an active membership");
    await press(page, button(page, 'I have a code'));
    await page.fill('#ask-code', 'good-good-good-good');
    await press(page, '#ask .go');
    await page.waitForSelector("text=You're in Plus");
    for (const name of ['Pool', 'Grape', 'Sunset', 'Mint', 'Duck', 'Plunger', 'Rocket', 'Block', 'Hearts', 'Stars', 'Bubbles']) {
      await press(page, page.locator('.picker button', { hasText: name }));
      await until(page, (n) => [...document.querySelectorAll('.picker [aria-pressed=true]')].some((b) => b.textContent === n), name, name);
    }
    assert.equal(await page.evaluate(() => document.querySelector('#welcome .mascot use').getAttribute('href')), '#mascot-plunger');
    await press(page, button(page, 'Copy code'));
    await press(page, button(page, 'Best rated near me'));
    await until(page, () => document.querySelector('.card h2')?.textContent === 'Far One' || document.querySelector('.row'), null, 'Best rated near me');
    await page.waitForFunction(() => document.querySelectorAll('.row').length === 1, null, { timeout: 8000 });
    await press(page, button(page, 'Best rated'));
    await press(page, button(page, 'Plus spots'));
    await until(page, () => document.querySelector('.card h2')?.textContent === 'Hidden loo' && /Upstairs/.test(document.querySelector('#hero .mine').textContent), null, 'Plus spots');
    await press(page, button(page, 'Report this spot'));
    await page.waitForSelector('text=Reported, and hidden for you');
    assert.deepEqual(calls.find(([n]) => n === 'plus_report')[1], { code: 'GOODGOODGOODGOOD', id: 7 });
    await press(page, button(page, 'Clear filters'));

    await press(page, '#add');
    await press(page, button(page, 'This is the spot'));
    await page.fill('#ask-name', 'Gym');
    await press(page, '#ask .go');
    await press(page, button(page, 'Share as a secret spot'));
    await press(page, '#ask .go');
    await page.waitForSelector("text=once it's been checked");
    assert.equal(made('plus_share'), 1);

    await press(page, '#plus-open');
    await press(page, button(page, 'Add a stop'));
    await press(page, button(page, 'Cancel'));
    await press(page, button(page, 'Add a stop'));
    await press(page, button(page, 'This is the spot'));
    await page.fill('#ask-name', 'Concert');
    await press(page, '#ask .go');
    await press(page, button(page, 'See bathrooms'));
    await page.waitForSelector('.place');
    assert.match(await page.getAttribute('.place', 'href'), /^https:\/\/www\.google\.com\/maps\/dir\//);
    await press(page, button(page, 'Remove'));
    await until(page, () => !document.querySelector('.stop'), null, 'Remove stop');
    await press(page, button(page, 'Manage or cancel'));
    await page.waitForFunction(() => location.href.startsWith('about:blank'), null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  },
  async 'swiping the sheet up and down'() {
    const { ctx, page } = await open();
    await press(page, '#start');
    await page.waitForSelector('.card');
    await page.waitForTimeout(700);
    const touch = await ctx.newCDPSession(page);
    const swipe = async (from, to) => {
      const at = (y) => [{ x: 195, y }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
      for (let i = 1; i <= 8; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + ((to - from) * i) / 8) });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const box = await button(page, 'Take me there').boundingBox();
    await swipe(box.y + 30, box.y - 200);
    await until(page, () => document.body.hasAttribute('data-open'), null, 'swipe up from the main button');
    assert.equal(await page.evaluate(() => document.querySelector('#guide').open), false, 'a swipe must not press the button');
    await page.waitForTimeout(600);
    await swipe(130, 420);
    await until(page, () => !document.body.hasAttribute('data-open'), null, 'swipe down');
  },
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, bearing, walkMinutes, formatDistance, turn, compassWord } from '../js/geo.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('distance', () => {
  near(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), 111195, 50);
  assert.equal(distance({ lat: 5, lon: 5 }, { lat: 5, lon: 5 }), 0);
});
test('bearing', () => {
  const o = { lat: 40, lon: -74 };
  near(bearing(o, { lat: 41, lon: -74 }), 0, 0.1);
  near(bearing(o, { lat: 40, lon: -73.99 }), 90, 0.1);
  near(bearing(o, { lat: 40, lon: -74.01 }), 270, 0.1);
});
test('walking time is never zero', () => {
  assert.equal(walkMinutes(5), 1);
  assert.equal(walkMinutes(800), 13);
});
test('formatDistance', () => {
  assert.equal(formatDistance(83, false), '80 m');
  assert.equal(formatDistance(7, false), '7 m');
  assert.equal(formatDistance(1540, false), '1.5 km');
  assert.equal(formatDistance(100, true), '330 ft');
  assert.equal(formatDistance(800, true), '0.5 mi');
  assert.equal(formatDistance(997, false), '1.0 km');
});
test('arrow takes the short way across north', () => {
  assert.equal(turn(359, 1), 2);
  assert.equal(turn(1, 359), -2);
  assert.equal(turn(721, 0), -1);
});
test('compassWord', () => {
  assert.equal(compassWord(359), 'north');
  assert.equal(compassWord(46), 'north-east');
  assert.equal(compassWord(270), 'west');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isOpen } from '../js/hours.js';

// 2026-06-01 is a Monday.
const at = (day, h, m = 0) => new Date(2026, 5, day, h, m);

test('always open', () => assert.equal(isOpen('24/7', at(1, 3)), true));
test('weekday range', () => {
  assert.equal(isOpen('Mo-Fr 08:00-18:00', at(1, 9)), true);
  assert.equal(isOpen('Mo-Fr 08:00-18:00', at(1, 18)), false);
  assert.equal(isOpen('Mo-Fr 08:00-18:00', at(6, 9)), false);
});
test('no days means every day', () => assert.equal(isOpen('08:00-22:00', at(7, 21, 59)), true));
test('split hours and several rules', () => {
  const s = 'Mo-Fr 08:00-12:00, 14:00-18:00; Sa,Su 10:00-12:00';
  assert.equal(isOpen(s, at(1, 13)), false);
  assert.equal(isOpen(s, at(1, 15)), true);
  assert.equal(isOpen(s, at(7, 11)), true);
});
test('past midnight belongs to the day it started', () => {
  assert.equal(isOpen('Fr 18:00-02:00', at(6, 1)), true);
  assert.equal(isOpen('Fr 18:00-02:00', at(5, 1)), false);
  assert.equal(isOpen('Su 18:00-26:00', at(1, 1)), true);
});
test('later rule overrides earlier', () => {
  assert.equal(isOpen('Mo-Su 08:00-20:00; We off', at(3, 12)), false);
  assert.equal(isOpen('08:00-20:00; PH off', at(3, 12)), true);
});
test('day ranges wrap around the week', () => assert.equal(isOpen('Sa-Mo 08:00-20:00', at(7, 12)), true));
test('same start and end means all day', () => assert.equal(isOpen('00:00-00:00', at(3, 12)), true));
test('anything unrecognised is unknown', () => {
  for (const s of [undefined, '', 'sunrise-sunset', 'Apr-Oct 08:00-20:00', 'Mo-Fr 08:00+', 'by appointment',
    'Mo-Fr 08:00-12:00, Sa 10:00-12:00', 'Mo-Fr 08:00-18:00; sunset-22:00'])
    assert.equal(isOpen(s, at(1, 9)), null, String(s));
});

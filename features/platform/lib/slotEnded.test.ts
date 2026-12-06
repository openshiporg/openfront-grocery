import assert from 'node:assert/strict';
import test from 'node:test';
import { slotHasEnded, storeClock } from './format';

const PT = 'America/Los_Angeles';
// 2026-12-06 02:56 UTC is Saturday Dec 5, 6:56pm in the store.
const clock = storeClock(PT, new Date('2026-12-06T02:56:00Z'));
const day = (key: string) => `${key}T08:00:00.000Z`; // store-local midnight, as slots are saved

test('store clock is the store day and time, not the viewer or UTC', () => {
  assert.deepEqual(clock, { timeZone: PT, dateKey: '2026-12-05', time: '18:56' });
});

test('a slot today is over once its end time has passed', () => {
  assert.equal(slotHasEnded({ date: day('2026-12-05'), endTime: '12:00' }, clock), true);
  assert.equal(slotHasEnded({ date: day('2026-12-05'), endTime: '18:56' }, clock), true);
  assert.equal(slotHasEnded({ date: day('2026-12-05'), endTime: '20:00' }, clock), false);
});

test('earlier days are over, later days are not', () => {
  assert.equal(slotHasEnded({ date: day('2026-12-04'), endTime: '23:00' }, clock), true);
  assert.equal(slotHasEnded({ date: day('2026-12-06'), endTime: '08:00' }, clock), false);
});

test('a slot with no usable date or end time is never called over today', () => {
  assert.equal(slotHasEnded({ date: null, endTime: '08:00' }, clock), false);
  assert.equal(slotHasEnded({ date: day('2026-12-05'), endTime: null }, clock), false);
});

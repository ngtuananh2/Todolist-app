const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  MAX_INTERVAL_MINUTES,
  normalizeIntervalMinutes,
  getNextReminderAt
} = require('../src/services/waterReminder.service');

test('normalizes water reminder intervals within the supported range', () => {
  assert.equal(normalizeIntervalMinutes(), DEFAULT_INTERVAL_MINUTES);
  assert.equal(normalizeIntervalMinutes(1), MIN_INTERVAL_MINUTES);
  assert.equal(normalizeIntervalMinutes(999), MAX_INTERVAL_MINUTES);
  assert.equal(normalizeIntervalMinutes(42.6), 43);
});

test('calculates the next water reminder from the current time', () => {
  const now = new Date('2026-12-31T10:00:00.000Z');
  assert.equal(getNextReminderAt(now, 30), Date.parse('2026-12-31T10:30:00.000Z'));
  assert.equal(getNextReminderAt(now, 1), Date.parse('2026-12-31T10:15:00.000Z'));
});

test('rejects an invalid current time', () => {
  assert.throws(() => getNextReminderAt('not-a-date'), /ngày hợp lệ/);
});
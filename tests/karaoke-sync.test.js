'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { findActiveIndex, PlaybackClock } = require('../desktop/renderer/sync-engine');

test('findActiveIndex binary-searches lines and words accurately', () => {
  const lines = [
    { startTimeMs: 5000, text: 'Line 1' },
    { startTimeMs: 10000, text: 'Line 2' },
    { startTimeMs: 15000, text: 'Line 3' }
  ];

  assert.equal(findActiveIndex(lines, 1000), -1);
  assert.equal(findActiveIndex(lines, 5000), 0);
  assert.equal(findActiveIndex(lines, 9999), 0);
  assert.equal(findActiveIndex(lines, 10000), 1);
  assert.equal(findActiveIndex(lines, 99999), 2);
});

test('PlaybackClock interpolates while playing and freezes on pause', () => {
  const clock = new PlaybackClock();
  clock.sync(10000, true, 1.0, 1000);

  assert.equal(clock.getPositionMs(1500), 10500);
  assert.equal(clock.getPositionMs(2250), 11250);

  // Small jitter (< 250ms) does not cause backward snap
  clock.sync(11100, true, 1.0, 2250);
  assert.equal(clock.getPositionMs(2250), 11250);

  // Seek (> 250ms) snaps immediately
  clock.sync(45000, true, 1.0, 3000);
  assert.equal(clock.getPositionMs(3000), 45000);

  // Pause freezes position
  clock.sync(45500, false, 1.0, 3500);
  assert.equal(clock.getPositionMs(9000), 45500);
});

test('PlaybackClock applies user timingOffsetMs', () => {
  const clock = new PlaybackClock();
  clock.setTimingOffset(-300);
  clock.sync(10000, true, 1.0, 1000);
  assert.equal(clock.getPositionMs(1500), 10200);
});

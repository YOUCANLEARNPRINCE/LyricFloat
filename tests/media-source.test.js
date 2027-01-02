'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { isBrowserStateLive, pickActiveMedia } = require('../desktop/main/media-source');

const MINUTE = 60000;
const paused = { title: 'Song', artist: 'Artist', isPlaying: false };
const playing = { ...paused, isPlaying: true };
const radio = (isPlaying) => ({ active: true, isPlaying });
const smtc = (sourceApp, isPlaying) => ({ active: true, title: 'Other', artist: 'Someone', sourceApp, isPlaying });

test('a paused browser song stays live only while its browser is connected', () => {
  assert.equal(isBrowserStateLive({ payload: paused, ageMs: 10 * MINUTE, clientConnected: true }), true);
  assert.equal(isBrowserStateLive({ payload: paused, ageMs: 10 * MINUTE, clientConnected: false }), false);
  assert.equal(isBrowserStateLive({ payload: playing, ageMs: 11000, clientConnected: true }), false);
  assert.equal(isBrowserStateLive({ payload: playing, ageMs: 9000, clientConnected: false }), true);
  assert.equal(isBrowserStateLive({ payload: null, ageMs: 0, clientConnected: true }), false);
});

test('a long-paused browser song keeps the widget when nothing else is playing', () => {
  const base = { browserPayload: paused, browserAgeMs: 5 * MINUTE };
  assert.equal(pickActiveMedia(base).origin, 'chrome');
  assert.equal(pickActiveMedia({ ...base, smtcPayload: smtc('chrome.exe', false) }).origin, 'chrome');
  assert.equal(pickActiveMedia({ ...base, radioState: radio(false) }).origin, 'chrome');
});

test('a long-paused browser song yields to media that is playing', () => {
  const base = { browserPayload: paused, browserAgeMs: 5 * MINUTE };
  assert.equal(pickActiveMedia({ ...base, radioState: radio(true) }).origin, 'radio');
  assert.equal(pickActiveMedia({ ...base, smtcPayload: smtc('chrome.exe', true) }).origin, 'smtc');
  assert.equal(pickActiveMedia({ ...base, smtcPayload: smtc('Spotify.exe', false) }).origin, 'smtc');
});

test('source preference and LyricFloat self-filtering are respected', () => {
  const all = { browserPayload: playing, smtcPayload: smtc('Spotify.exe', true), radioState: radio(true) };
  assert.equal(pickActiveMedia(all).origin, 'chrome');
  assert.equal(pickActiveMedia({ ...all, sourcePref: 'smtc' }).origin, 'smtc');
  assert.equal(pickActiveMedia({ ...all, sourcePref: 'radio' }).origin, 'radio');
  assert.equal(pickActiveMedia({ sourcePref: 'chrome', smtcPayload: smtc('Spotify.exe', true) }).origin, 'smtc');
  assert.equal(pickActiveMedia({ smtcPayload: smtc('LyricFloat.exe', true) }).origin, 'none');
});

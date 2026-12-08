'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { routeMediaCommand } = require('../desktop/main/playback-router');

test('routeMediaCommand rejects TOGGLE_PLAY with NO_ACTIVE_SESSION when no source is bound', () => {
  let winMediaCalled = false;
  const res = routeMediaCommand({
    command: 'TOGGLE_PLAY',
    settings: { window: { soundTarget: 'system' } },
    activeMediaOrigin: 'none',
    hasBrowserClient: false,
    hasSmtcSession: false,
    winMediaAvailable: true,
    radioEnabled247: false,
    sendToBrowser: () => {},
    sendToWinMedia: () => { winMediaCalled = true; },
    controlRadio: () => {},
    startRadio: () => {}
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'NO_ACTIVE_SESSION');
  assert.equal(winMediaCalled, false);
});

test('routeMediaCommand routes TOGGLE_PLAY to chrome when browser client is connected', () => {
  let sentMsg = null;
  const res = routeMediaCommand({
    command: 'TOGGLE_PLAY',
    settings: { window: { soundTarget: 'spotify' } },
    activeMediaOrigin: 'chrome',
    hasBrowserClient: true,
    hasSmtcSession: false,
    winMediaAvailable: true,
    radioEnabled247: false,
    sendToBrowser: (m) => { sentMsg = m; },
    sendToWinMedia: () => {},
    controlRadio: () => {},
    startRadio: () => {}
  });
  assert.equal(res.ok, true);
  assert.equal(res.origin, 'chrome');
  assert.equal(sentMsg.command, 'TOGGLE_PLAY');
});

test('routeMediaCommand routes TOGGLE_PLAY to smtc when SMTC session is active', () => {
  let sentCmd = null;
  const res = routeMediaCommand({
    command: 'TOGGLE_PLAY',
    settings: { window: { soundTarget: 'system' } },
    activeMediaOrigin: 'smtc',
    hasBrowserClient: false,
    hasSmtcSession: true,
    winMediaAvailable: true,
    radioEnabled247: false,
    sendToBrowser: () => {},
    sendToWinMedia: (cmd) => { sentCmd = cmd; },
    controlRadio: () => {},
    startRadio: () => {}
  });
  assert.equal(res.ok, true);
  assert.equal(res.origin, 'smtc');
  assert.equal(sentCmd, 'TOGGLE_PLAY');
});

test('routeMediaCommand starts 24/7 radio when origin is none and radioEnabled247 is true', () => {
  let startedCat = null;
  const res = routeMediaCommand({
    command: 'TOGGLE_PLAY',
    settings: { window: { soundTarget: 'system' } },
    activeMediaOrigin: 'none',
    hasBrowserClient: false,
    hasSmtcSession: false,
    winMediaAvailable: false,
    radioEnabled247: true,
    radioCategory: 'hindi',
    sendToBrowser: () => {},
    sendToWinMedia: () => {},
    controlRadio: () => {},
    startRadio: (cat) => { startedCat = cat; }
  });
  assert.equal(res.ok, true);
  assert.equal(res.origin, 'radio');
  assert.equal(startedCat, 'hindi');
});

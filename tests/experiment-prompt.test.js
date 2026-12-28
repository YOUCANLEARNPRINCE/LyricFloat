'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  isAllowedDownloadUrl,
  parseLatestExperiment,
  shouldPromptExperiment,
  promptForExperiment
} = require('../desktop/main/experiment-prompt');
const { DEFAULT_SETTINGS, validateSettings } = require('../desktop/main/settings-store');

test('parseLatestExperiment selects newest non-draft experiment prerelease with safe Setup.exe URL', () => {
  const result = parseLatestExperiment([
    {
      tag_name: 'v2.3.1',
      prerelease: false,
      draft: false,
      assets: [{ name: 'LyricFloat-Setup-2.3.1.exe', browser_download_url: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/v2.3.1/LyricFloat-Setup-2.3.1.exe' }]
    },
    {
      tag_name: 'experiment-2',
      prerelease: true,
      draft: true,
      assets: [{ name: 'LyricFloat-Experiment-2-Setup.exe', browser_download_url: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/experiment-2/LyricFloat-Experiment-2-Setup.exe' }]
    },
    {
      tag_name: 'experiment-1',
      name: 'LyricFloat Experiment 1 (live liquid glass)',
      prerelease: true,
      draft: false,
      html_url: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/tag/experiment-1',
      assets: [
        { name: 'LyricFloat-Experiment-1-Portable.exe', browser_download_url: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/experiment-1/LyricFloat-Experiment-1-Portable.exe' },
        { name: 'LyricFloat-Experiment-1-Setup.exe', browser_download_url: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/experiment-1/LyricFloat-Experiment-1-Setup.exe' }
      ]
    }
  ]);

  assert.ok(result);
  assert.equal(result.tag, 'experiment-1');
  assert.equal(result.setupFilename, 'LyricFloat-Experiment-1-Setup.exe');
  assert.ok(isAllowedDownloadUrl(result.setupUrl));
});

test('parseLatestExperiment rejects untrusted download origins', () => {
  const result = parseLatestExperiment([
    {
      tag_name: 'experiment-9',
      prerelease: true,
      draft: false,
      assets: [{ name: 'LyricFloat-Experiment-9-Setup.exe', browser_download_url: 'https://evil.example/Setup.exe' }]
    }
  ]);
  assert.equal(result, null);
});

test('shouldPromptExperiment respects packaged state, seenTag, and experiment builds', () => {
  const exp = {
    tag: 'experiment-1',
    setupUrl: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/experiment-1/LyricFloat-Experiment-1-Setup.exe'
  };
  assert.equal(shouldPromptExperiment({ isPackaged: true, isWindowsStore: false, currentVersion: '2.3.2', seenTag: '', experiment: exp }), true);
  assert.equal(shouldPromptExperiment({ isPackaged: false, isWindowsStore: false, currentVersion: '2.3.2', seenTag: '', experiment: exp }), false);
  assert.equal(shouldPromptExperiment({ isPackaged: true, isWindowsStore: true, currentVersion: '2.3.2', seenTag: '', experiment: exp }), false);
  assert.equal(shouldPromptExperiment({ isPackaged: true, isWindowsStore: false, currentVersion: '2.3.2-experiment.1', seenTag: '', experiment: exp }), false);
  assert.equal(shouldPromptExperiment({ isPackaged: true, isWindowsStore: false, currentVersion: '2.3.2', seenTag: 'experiment-1', experiment: exp }), false);
});

test('promptForExperiment handles Keep Separate and Dismiss choices safely', async () => {
  const exp = {
    tag: 'experiment-1',
    name: 'LyricFloat Experiment 1',
    setupFilename: 'LyricFloat-Experiment-1-Setup.exe',
    setupUrl: 'https://github.com/YOUCANLEARNPRINCE/LyricFloat/releases/download/experiment-1/LyricFloat-Experiment-1-Setup.exe'
  };

  let openedUrl = '';
  let seen = '';
  const action1 = await promptForExperiment({
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    shell: { openExternal: async (u) => { openedUrl = u; } },
    app: { quit: () => {} },
    experiment: exp,
    currentVersion: '2.3.2',
    onSeen: (t) => { seen = t; }
  });
  assert.equal(action1, 'separate');
  assert.equal(seen, 'experiment-1');
  assert.equal(openedUrl, exp.setupUrl);

  openedUrl = '';
  const action2 = await promptForExperiment({
    dialog: { showMessageBox: async () => ({ response: 2 }) },
    shell: { openExternal: async (u) => { openedUrl = u; } },
    app: { quit: () => {} },
    experiment: exp,
    currentVersion: '2.3.2',
    onSeen: () => {}
  });
  assert.equal(action2, 'dismissed');
  assert.equal(openedUrl, '');
});

test('seenExperimentTag validates safely and website includes experiment-1 channel', () => {
  assert.equal(DEFAULT_SETTINGS.system.seenExperimentTag, '');
  assert.equal(validateSettings({ system: { seenExperimentTag: 'experiment-1' } }).system.seenExperimentTag, 'experiment-1');
  assert.equal(validateSettings({ system: { seenExperimentTag: '../evil' } }).system.seenExperimentTag, '');

  const siteData = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/data/site-data.json'), 'utf8'));
  assert.equal(siteData.experiment.enabled, true);
  assert.equal(siteData.experiment.tag, 'experiment-1');
  assert.ok(isAllowedDownloadUrl(siteData.experiment.setup.url));
  assert.ok(isAllowedDownloadUrl(siteData.experiment.portable.url));

  const indexHtml = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
  for (const id of ['experimentPanel', 'expTitle', 'expBadge', 'expSummary', 'expNotes', 'expSetupBtn', 'expPortableBtn', 'expNotesLink']) {
    assert.ok(indexHtml.includes(`id="${id}"`), `docs/index.html missing id="${id}"`);
  }
});

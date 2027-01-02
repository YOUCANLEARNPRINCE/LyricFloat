'use strict';

const { app, dialog } = require('electron');

// Set by the builder for test versions, which must never turn into the public one
const isTestBuild = Boolean(require('../package.json').testBuild);

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const ERROR_MESSAGE = 'Could not check for updates. LyricFloat will try again later.';
// The player often stays open for days, so one check at the start is not enough
const RECHECK_MS = 6 * 60 * 60 * 1000;

function createUpdaterService({ getSettings, broadcastUpdateState, writeDiagLog = () => {} }) {
  let state = {
    status: 'idle', // idle | checking | available | downloading | downloaded | up-to-date | error | disabled
    currentVersion: app.getVersion(),
    latestVersion: app.getVersion(),
    percent: 0,
    message: ''
  };

  let initialized = false;
  let startupTimer = null;
  let recheckTimer = null;

  function setState(patch) {
    state = { ...state, ...patch };
    if (typeof broadcastUpdateState === 'function') {
      broadcastUpdateState(state);
    }
  }

  function isDisabledEnvironment() {
    // Microsoft Store (MSIX) builds update natively via Windows Store; unpackaged dev builds skip self-update.
    // The portable file can't replace itself: the updater would install a second copy next to it.
    return Boolean(process.windowsStore || isTestBuild || isPortable() || !app.isPackaged || !autoUpdater);
  }

  function isPortable() {
    return Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  }

  function disabledMessage() {
    if (process.windowsStore) return 'Updates come from the Microsoft Store.';
    if (isTestBuild) return 'This test version is updated by hand.';
    if (isPortable()) return 'The portable version does not update itself. Download new versions from the LyricFloat website.';
    return 'Updates work in the installed app.';
  }

  function getMode() {
    const s = typeof getSettings === 'function' ? getSettings() : null;
    const mode = s && s.system && s.system.autoUpdateMode;
    return mode === 'prompt' || mode === 'manual' ? mode : 'silent';
  }

  function init() {
    if (initialized) return;
    initialized = true;

    if (isDisabledEnvironment()) {
      setState({
        status: 'disabled',
        message: disabledMessage()
      });
      return;
    }

    autoUpdater.autoDownload = getMode() === 'silent';
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;

    autoUpdater.on('checking-for-update', () => {
      setState({ status: 'checking', message: 'Checking for updates...' });
    });

    autoUpdater.on('update-available', (info) => {
      const ver = (info && info.version) || state.currentVersion;
      const mode = getMode();
      setState({
        status: 'available',
        latestVersion: ver,
        message: mode === 'silent' ? `Downloading LyricFloat v${ver} in background...` : `LyricFloat v${ver} is available.`
      });

      if (mode === 'silent') {
        autoUpdater.downloadUpdate().catch((err) => {
          writeDiagLog(`updater download error: ${err && err.message ? err.message : err}`);
        });
      } else if (mode === 'prompt') {
        dialog
          .showMessageBox({
            type: 'info',
            title: 'LyricFloat Update Available',
            message: `LyricFloat v${ver} is available (current: v${state.currentVersion}).`,
            detail: 'Download the lightweight delta update now? Your settings and lyrics cache will be preserved.',
            buttons: ['Download & Update', 'Later'],
            defaultId: 0,
            cancelId: 1
          })
          .then((res) => {
            if (res.response === 0) {
              autoUpdater.downloadUpdate().catch(() => {});
            }
          })
          .catch(() => {});
      }
    });

    autoUpdater.on('update-not-available', () => {
      setState({ status: 'up-to-date', percent: 0, message: `LyricFloat v${state.currentVersion} is up to date.` });
    });

    autoUpdater.on('download-progress', (p) => {
      const pct = Math.max(0, Math.min(100, Math.round((p && p.percent) || 0)));
      setState({ status: 'downloading', percent: pct, message: `Downloading update (${pct}%)...` });
    });

    autoUpdater.on('update-downloaded', (info) => {
      const ver = (info && info.version) || state.latestVersion;
      setState({
        status: 'downloaded',
        latestVersion: ver,
        percent: 100,
        message: `LyricFloat v${ver} ready — will install on quit or click Restart.`
      });

      if (getMode() === 'prompt') {
        dialog
          .showMessageBox({
            type: 'info',
            title: 'LyricFloat Update Ready',
            message: `LyricFloat v${ver} is ready to install.`,
            detail: 'Restart LyricFloat now to apply the update, or choose Install on Quit.',
            buttons: ['Restart & Update Now', 'Install on Quit'],
            defaultId: 0,
            cancelId: 1
          })
          .then((res) => {
            if (res.response === 0) {
              autoUpdater.quitAndInstall(false, true);
            }
          })
          .catch(() => {});
      }
    });

    autoUpdater.on('error', (err) => {
      writeDiagLog(`updater error: ${err && err.message ? err.message : 'unknown'}`);
      setState({ status: 'error', message: ERROR_MESSAGE });
    });

    // Startup check after 8 seconds (zero impact on cold launch time)
    startupTimer = setTimeout(() => {
      startupTimer = null;
      if (getMode() !== 'manual') {
        checkForUpdates({ manual: false });
      }
    }, 8000);
    if (startupTimer.unref) startupTimer.unref();

    recheckTimer = setInterval(() => {
      const busy = ['checking', 'available', 'downloading', 'downloaded'].includes(state.status);
      if (getMode() !== 'manual' && !busy) checkForUpdates({ manual: false });
    }, RECHECK_MS);
    if (recheckTimer.unref) recheckTimer.unref();
  }

  async function checkForUpdates({ manual = false } = {}) {
    if (isDisabledEnvironment()) {
      return { ok: false, state };
    }
    try {
      autoUpdater.autoDownload = manual ? true : getMode() === 'silent';
      await autoUpdater.checkForUpdates();
      return { ok: true, state };
    } catch (err) {
      const msg = err && err.message ? err.message : 'Update check failed';
      setState({ status: 'error', message: ERROR_MESSAGE });
      return { ok: false, error: msg, state };
    }
  }

  function downloadUpdate() {
    if (isDisabledEnvironment()) return false;
    autoUpdater.downloadUpdate().catch(() => {});
    return true;
  }

  function quitAndInstall() {
    if (isDisabledEnvironment() || state.status !== 'downloaded') return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  }

  function getState() {
    return state;
  }

  function dispose() {
    clearInterval(recheckTimer);
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
  }

  return {
    init,
    checkForUpdates,
    downloadUpdate,
    quitAndInstall,
    getState,
    dispose
  };
}

module.exports = {
  createUpdaterService
};

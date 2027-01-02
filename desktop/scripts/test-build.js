'use strict';

// electron-builder settings for TestLyricFloat, the test app that is installed once and then
// updated in place. How to build and update it: desktop/TEST_APP.md
const { build } = require('../package.json');

const version = process.env.TEST_VERSION;
if (!/^\d+\.\d+\.\d+-test\.\d+$/.test(version || '')) throw new Error('Set TEST_VERSION, for example 3.1.0-test.8');
const name = process.env.TEST_NAME || 'TestLyricFloat';

module.exports = {
  ...build,
  // Never the public app's id, or the two would replace each other
  appId: `com.princevadukul.lyricfloat.test${name === 'TestLyricFloat' ? '' : `.${name.toLowerCase()}`}`,
  productName: name,
  // This productName names the settings folder, which the earlier test versions used too
  extraMetadata: { name: 'lyricfloat-test', productName: 'LyricFloat Test', version, testBuild: true },
  win: { ...build.win, target: [{ target: 'nsis', arch: ['x64'] }] },
  nsis: {
    oneClick: true,
    perMachine: false,
    createDesktopShortcut: name === 'TestLyricFloat',
    createStartMenuShortcut: name === 'TestLyricFloat',
    shortcutName: name,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
    include: 'scripts/test-installer.nsh',
    artifactName: `${name}.exe`
  },
  publish: null
};

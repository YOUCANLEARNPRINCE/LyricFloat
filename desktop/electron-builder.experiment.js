'use strict';

/**
 * Builds LyricFloat as a separate app that installs beside the released one: its own name,
 * install folder, settings and shortcuts. Experiments don't update themselves.
 */
const { build } = require('./package.json');

const EXPERIMENT = 1;
const productName = `LyricFloat Experiment ${EXPERIMENT}`;

module.exports = {
  ...build,
  appId: `${build.appId}.experiment${EXPERIMENT}`,
  productName,
  extraMetadata: {
    name: `lyricfloat-experiment-${EXPERIMENT}`,
    productName,
    version: `${require('./package.json').version}-experiment.${EXPERIMENT}`
  },
  nsis: {
    ...build.nsis,
    artifactName: `LyricFloat-Experiment-${EXPERIMENT}-Setup.exe`,
    shortcutName: productName
  },
  portable: { artifactName: `LyricFloat-Experiment-${EXPERIMENT}-Portable.exe` },
  publish: null
};

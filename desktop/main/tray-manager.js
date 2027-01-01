'use strict';

const { Menu } = require('electron');

function buildContextMenu({
  settings,
  isExpandedMode,
  onToggleExpand,
  onToggleHidden,
  onToggleDynamicIsland,
  onToggleSyncMode,
  onOpenSettings,
  onOpenWelcome,
  onToggleClickThrough,
  onToggleAlwaysOnTop,
  onResetPosition,
  onQuit
}) {
  const modeLabel =
    settings.lyrics.syncMode === 'spotify'
      ? 'Scrolling'
      : settings.lyrics.syncMode === 'line'
        ? 'Line by line'
        : 'Word by word';

  return Menu.buildFromTemplate([
    {
      label: isExpandedMode ? 'Close player' : 'Open player',
      click: onToggleExpand
    },
    {
      label: settings.window.hidden
        ? 'Show the full player (Ctrl+Shift+H)'
        : `Hide as a ${settings.window.hideStyle} (Ctrl+Shift+H)`,
      click: onToggleHidden
    },
    {
      label: 'Pin to top of screen',
      type: 'checkbox',
      checked: Boolean(settings.window.dynamicIsland),
      click: onToggleDynamicIsland
    },
    {
      label: `Lyrics: ${modeLabel} (switch)`,
      click: onToggleSyncMode
    },
    { type: 'separator' },
    {
      label: 'Settings...',
      click: () => onOpenSettings('player')
    },
    {
      label: 'Edit lyrics...',
      click: () => onOpenSettings('lyrics')
    },
    {
      label: 'Setup guide...',
      click: onOpenWelcome
    },
    { type: 'separator' },
    {
      label: 'Let clicks pass through (Ctrl+Shift+L)',
      type: 'checkbox',
      checked: Boolean(settings.window.clickThrough),
      click: onToggleClickThrough
    },
    {
      label: 'Always on top',
      type: 'checkbox',
      checked: Boolean(settings.window.alwaysOnTop),
      click: onToggleAlwaysOnTop
    },
    {
      label: 'Reset position',
      click: onResetPosition
    },
    { type: 'separator' },
    {
      label: 'Quit LyricFloat',
      click: onQuit
    }
  ]);
}

module.exports = {
  buildContextMenu
};

'use strict';

const { Menu } = require('electron');

function buildContextMenu({
  settings,
  isExpandedMode,
  isUserHidden,
  onToggleExpand,
  onToggleDynamicIsland,
  onToggleSyncMode,
  onOpenSettings,
  onOpenWelcome,
  onToggleVisibility,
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
      label: isUserHidden ? 'Show player (Ctrl+Shift+H)' : 'Hide player (Ctrl+Shift+H)',
      click: onToggleVisibility
    },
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

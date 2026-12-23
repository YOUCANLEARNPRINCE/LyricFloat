'use strict';

const { Menu } = require('electron');

function buildContextMenu({
  settings,
  isExpandedMode,
  isHudEditMode,
  isUserHidden,
  onToggleExpand,
  onToggleDynamicIsland,
  onToggleHudEdit,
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
      ? 'Spotify Lyrics'
      : settings.lyrics.syncMode === 'line'
        ? 'Line-by-Line'
        : 'Word-by-Word';

  return Menu.buildFromTemplate([
    {
      label: isExpandedMode ? 'Collapse to Mini HUD (Double-Click)' : 'Expand Full Player (Double-Click)',
      click: onToggleExpand
    },
    {
      label: 'Dynamic Island Mode',
      type: 'checkbox',
      checked: Boolean(settings.window.dynamicIsland),
      click: onToggleDynamicIsland
    },
    {
      label: isHudEditMode ? 'Finish Custom HUD Drag Mode' : 'Custom HUD Drag Mode',
      type: 'checkbox',
      checked: Boolean(isHudEditMode),
      click: onToggleHudEdit
    },
    {
      label: `Lyrics Type: ${modeLabel} (Switch)`,
      click: onToggleSyncMode
    },
    { type: 'separator' },
    {
      label: 'Open LyricFloat Studio...',
      click: () => onOpenSettings('vibe')
    },
    {
      label: 'Custom HUD & Vibe Builder...',
      click: () => onOpenSettings('hud')
    },
    {
      label: 'Edit Song Lyrics (LRC)...',
      click: () => onOpenSettings('lyrics')
    },
    {
      label: 'Run Setup Wizard...',
      click: onOpenWelcome
    },
    { type: 'separator' },
    {
      label: isUserHidden ? 'Restore Full Notch (Ctrl+Shift+H)' : 'Minimize to Song Disc / Small Notch (Ctrl+Shift+H)',
      click: onToggleVisibility
    },
    {
      label: settings.window.clickThrough ? 'Unlock Click-Through (Ctrl+Shift+L)' : 'Lock Click-Through (Ctrl+Shift+L)',
      type: 'checkbox',
      checked: Boolean(settings.window.clickThrough),
      click: onToggleClickThrough
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: Boolean(settings.window.alwaysOnTop),
      click: onToggleAlwaysOnTop
    },
    {
      label: 'Reset Position',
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

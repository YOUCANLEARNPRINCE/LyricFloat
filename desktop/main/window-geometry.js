'use strict';

function getDefaultPosition(primaryDisplay, width, height) {
  const { x, y, width: waW, height: waH } = primaryDisplay.workArea;
  return {
    x: x + waW - width - 24,
    y: y + waH - height - 24,
    displayId: primaryDisplay.id
  };
}

function isPointOnAnyDisplay(displays, x, y, width, height) {
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  const centerX = x + Math.floor(width / 2);
  const centerY = y + Math.floor(height / 2);
  return displays.some((d) => {
    const wa = d.workArea;
    return (
      centerX >= wa.x &&
      centerX <= wa.x + wa.width &&
      centerY >= wa.y &&
      centerY <= wa.y + wa.height
    );
  });
}

function isFixedIslandStage(settings, isHudEditMode = false, isUserHidden = false) {
  return Boolean(
    settings &&
    settings.window &&
    settings.window.dynamicIsland &&
    !isHudEditMode &&
    !isUserHidden &&
    !(settings.lyrics && settings.lyrics.syncMode === 'spotify')
  );
}

function getStealthBounds(settings, display) {
  const wa = display.workArea;
  const hideStyle = (settings && settings.window && settings.window.hideStyle) === 'pill' ? 'pill' : 'disc';
  if (hideStyle === 'pill') {
    const width = 136;
    const height = 32;
    const isFlush = Boolean(settings && settings.window && settings.window.notchStyle === 'flush');
    return {
      x: wa.x + Math.round((wa.width - width) / 2),
      y: isFlush ? wa.y : wa.y + 6,
      width,
      height,
      topRadius: isFlush ? 0 : 16,
      bottomRadius: 16
    };
  }
  // Mini Song Disc: docked automatically at top-left edge
  const size = 54;
  return {
    x: wa.x + 12,
    y: wa.y + 12,
    width: size,
    height: size,
    topRadius: Math.floor(size / 2),
    bottomRadius: Math.floor(size / 2)
  };
}

function computeClampedTargetBounds(display, fromBounds, targetW, targetH, anchorCenter = false, settings = null, isHudEditMode = false, isUserHidden = false) {
  if (isUserHidden) {
    const sb = getStealthBounds(settings, display);
    return { x: sb.x, y: sb.y, width: sb.width, height: sb.height };
  }
  const wa = display.workArea;
  if (settings && settings.window && settings.window.dynamicIsland) {
    const isFlush = settings.window.notchStyle === 'flush';
    const islandX = wa.x + Math.round((wa.width - targetW) / 2);
    const islandY = isFixedIslandStage(settings, isHudEditMode, isUserHidden) ? wa.y : (isFlush ? wa.y : wa.y + 6);
    return { x: islandX, y: islandY, width: Math.round(targetW), height: Math.round(targetH) };
  }

  let rawX = fromBounds.x;
  let rawY = fromBounds.y;
  if (anchorCenter) {
    const centerX = fromBounds.x + fromBounds.width / 2;
    const centerY = fromBounds.y + fromBounds.height / 2;
    rawX = centerX - targetW / 2;
    rawY = centerY - targetH / 2;
  }

  const nextX = Math.round(Math.min(Math.max(rawX, wa.x + 8), wa.x + wa.width - targetW - 8));
  const nextY = Math.round(Math.min(Math.max(rawY, wa.y + 8), wa.y + wa.height - targetH - 8));
  return { x: nextX, y: nextY, width: Math.round(targetW), height: Math.round(targetH) };
}

function buildRoundedRectShape(width, height, topRadius, bottomRadius = topRadius) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const maxR = Math.floor(Math.min(w, h) / 2);
  const tr = Math.max(0, Math.min(maxR, Math.round(topRadius)));
  const br = Math.max(0, Math.min(maxR, Math.round(bottomRadius)));
  const topRows = tr > 1 ? tr : 0;
  const botRows = br > 1 ? br : 0;
  if (topRows === 0 && botRows === 0) return [{ x: 0, y: 0, width: w, height: h }];

  const rects = [];
  for (let y = 0; y < topRows; y++) {
    const dy = tr - y - 0.5;
    const dx = Math.sqrt(Math.max(0, tr * tr - dy * dy));
    const inset = Math.max(0, Math.floor(tr - dx));
    rects.push({ x: inset, y, width: Math.max(1, w - inset * 2), height: 1 });
  }
  const midH = h - topRows - botRows;
  if (midH > 0) {
    rects.push({ x: 0, y: topRows, width: w, height: midH });
  }
  for (let i = 0; i < botRows; i++) {
    const y = h - botRows + i;
    const dy = i + 0.5;
    const dx = Math.sqrt(Math.max(0, br * br - dy * dy));
    const inset = Math.max(0, Math.floor(br - dx));
    rects.push({ x: inset, y, width: Math.max(1, w - inset * 2), height: 1 });
  }
  return rects;
}

function getEffectiveRadii(height, settings, isExpandedMode = false, isUserHidden = false) {
  if (isUserHidden) {
    const hideStyle = (settings && settings.window && settings.window.hideStyle) === 'pill' ? 'pill' : 'disc';
    if (hideStyle === 'pill') {
      const isFlush = Boolean(settings && settings.window && settings.window.notchStyle === 'flush');
      return { topRadius: isFlush ? 0 : Math.floor(height / 2), bottomRadius: Math.floor(height / 2) };
    }
    const r = Math.floor(height / 2);
    return { topRadius: r, bottomRadius: r };
  }
  const isIsland = Boolean(settings && settings.window && settings.window.dynamicIsland);
  const isFlush = Boolean(isIsland && settings.window && settings.window.notchStyle === 'flush');
  const isSpotify = Boolean(settings && settings.lyrics && settings.lyrics.syncMode === 'spotify');
  if (isFlush) {
    const bottomRadius = isExpandedMode ? 34 : Math.min(20, Math.floor(height / 2));
    return { topRadius: 0, bottomRadius };
  }
  if (isIsland && !isExpandedMode && !isSpotify) {
    const r = Math.floor(height / 2);
    return { topRadius: r, bottomRadius: r };
  }
  if (isIsland && isExpandedMode) {
    return { topRadius: 34, bottomRadius: 34 };
  }
  const r = (settings && settings.appearance && settings.appearance.borderRadius) || 22;
  return { topRadius: r, bottomRadius: r };
}

function getIslandMetrics(settings) {
  const win = (settings && settings.window) || {};
  const userW = Math.max(220, Math.min(700, Number(win.width) || 380));
  const userH = Math.max(44, Math.min(260, Number(win.height) || 104));
  const pillIdleW = Math.max(220, Math.min(540, Math.round(userW * 0.72)));
  const pillIdleHoverW = Math.min(620, pillIdleW + 56);
  const pillPlayW = Math.max(240, Math.min(640, Math.round(userW)));
  const pillHoverW = Math.min(680, pillPlayW + 58);
  const pillH = Math.max(40, Math.min(92, Math.round(44 + (userH - 104) * 0.28)));
  const pillPlayH = Math.min(96, pillH + 2);
  const expW = Math.max(480, Math.min(700, Math.round(userW + 100)));
  const expH = Math.max(288, Math.min(340, Math.round(300 + (userH - 104) * 0.3)));
  const stageW = Math.max(500, Math.min(780, Math.max(expW, pillHoverW) + 48));
  const stageH = expH + 42;
  return { stageW, stageH, pillIdleW, pillIdleHoverW, pillPlayW, pillHoverW, pillH, pillPlayH, expW, expH };
}

function getTargetDimensions(settings, disp, state = {}) {
  const { isExpandedMode = false, isHudEditMode = false, isUserHidden = false, isNotchDormant = false, isNotchHovered = false, lastIsPlaying = false } = state;
  if (isUserHidden) {
    const sb = getStealthBounds(settings, disp);
    return { targetW: sb.width, targetH: sb.height };
  }
  const isSpotifyMode = settings.lyrics && settings.lyrics.syncMode === 'spotify';
  const isIsland = Boolean(settings.window && settings.window.dynamicIsland);
  const maxResponsiveW = Math.min(480, Math.max(280, Math.round(disp.workArea.width * 0.42)));

  if (isFixedIslandStage(settings, isHudEditMode, isUserHidden)) {
    const m = getIslandMetrics(settings);
    return { targetW: m.stageW, targetH: m.stageH };
  }
  if (isExpandedMode) {
    return {
      targetW: Math.min(Math.max(480, settings.window.width), Math.max(480, Math.round(disp.workArea.width * 0.65))),
      targetH: isSpotifyMode ? Math.max(380, settings.window.height) : Math.max(300, settings.window.height)
    };
  }
  if (isHudEditMode) {
    return {
      targetW: Math.max(340, settings.window.width),
      targetH: Math.max(106, settings.window.height)
    };
  }
  if (isIsland) {
    if (isSpotifyMode) {
      return {
        targetW: Math.min(maxResponsiveW, Math.max(320, settings.window.width)),
        targetH: Math.max(176, settings.window.height)
      };
    }
    if (isNotchDormant && !isNotchHovered && !lastIsPlaying) {
      return { targetW: 124, targetH: 12 };
    }
    const baseW = lastIsPlaying
      ? Math.min(maxResponsiveW, Math.max(316, Math.min(400, settings.window.width)))
      : 220;
    const hasNext = Boolean(settings.appearance && settings.appearance.showNextLine);
    const baseH = lastIsPlaying ? (hasNext ? 46 : 42) : (hasNext ? 44 : 38);
    return {
      targetW: isNotchHovered ? Math.min(maxResponsiveW + 84, baseW + 84) : baseW,
      targetH: baseH
    };
  }
  if (isSpotifyMode) {
    return {
      targetW: Math.max(330, settings.window.width),
      targetH: Math.max(185, settings.window.height)
    };
  }
  return { targetW: settings.window.width, targetH: settings.window.height };
}

function buildOffsetRoundedRectShape(offsetX, offsetY, width, height, topRadius, bottomRadius = topRadius) {
  const ox = Math.max(0, Math.round(offsetX));
  const oy = Math.max(0, Math.round(offsetY));
  return buildRoundedRectShape(width, height, topRadius, bottomRadius).map((r) => ({
    x: r.x + ox,
    y: r.y + oy,
    width: r.width,
    height: r.height
  }));
}

function resolveShapeRadius(height, settings, isExpandedMode) {
  const preset = (settings && settings.window && settings.window.shapePreset) || 'capsule';
  const customR = Math.max(4, Math.min(Math.floor(height / 2), Number(settings && settings.appearance && settings.appearance.borderRadius) || 18));
  if (preset === 'sharp') return isExpandedMode ? 8 : 6;
  if (preset === 'squircle') return isExpandedMode ? 22 : Math.min(14, Math.floor(height / 2));
  if (preset === 'custom') return customR;
  return isExpandedMode ? 34 : Math.floor(height / 2);
}

// Length of the island's CSS morph. Keep in step with --morph-ms in renderer/styles.css
function getMorphMs(settings) {
  const preset = settings && settings.appearance && settings.appearance.animPreset;
  return { spring: 480, cinema: 680, instant: 0 }[preset] ?? 280;
}

function getIslandCardBounds(settings, state = {}) {
  const { isExpandedMode = false, isNotchDormant = false, isNotchHovered = false, lastIsPlaying = false } = state;
  const isFlush = Boolean(settings && settings.window && settings.window.notchStyle === 'flush');
  const m = getIslandMetrics(settings);
  let width = m.pillIdleW;
  let height = m.pillH;
  let topRadius = Math.floor(height / 2);
  let bottomRadius = Math.floor(height / 2);

  if (isExpandedMode) {
    width = m.expW;
    height = m.expH;
    const r = resolveShapeRadius(height, settings, true);
    topRadius = isFlush ? 0 : r;
    bottomRadius = isFlush ? Math.max(10, r) : r;
  } else if (isNotchDormant && !isNotchHovered && !lastIsPlaying) {
    width = 124;
    height = 12;
    topRadius = isFlush ? 0 : 6;
    bottomRadius = 6;
  } else {
    width = isNotchHovered
      ? (lastIsPlaying ? m.pillHoverW : m.pillIdleHoverW)
      : (lastIsPlaying ? m.pillPlayW : m.pillIdleW);
    height = lastIsPlaying ? m.pillPlayH : m.pillH;
    const r = resolveShapeRadius(height, settings, false);
    topRadius = isFlush ? 0 : r;
    bottomRadius = isFlush ? Math.min(20, r) : r;
  }

  return {
    x: Math.max(0, Math.round((m.stageW - width) / 2)),
    y: isFlush ? 0 : 6,
    width,
    height,
    topRadius,
    bottomRadius
  };
}

module.exports = {
  getDefaultPosition,
  isPointOnAnyDisplay,
  isFixedIslandStage,
  computeClampedTargetBounds,
  buildRoundedRectShape,
  buildOffsetRoundedRectShape,
  getIslandCardBounds,
  getIslandMetrics,
  getMorphMs,
  getStealthBounds,
  getEffectiveRadii,
  getTargetDimensions
};

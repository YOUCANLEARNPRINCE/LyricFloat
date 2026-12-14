(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LyricSync = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DRIFT_SNAP_THRESHOLD_MS = 250;

  /**
   * Binary searches sorted items by startTimeMs.
   * Returns -1 if posMs is before the first item.
   */
  function findActiveIndex(items, posMs) {
    if (!Array.isArray(items) || items.length === 0) return -1;
    let low = 0;
    let high = items.length - 1;
    let result = -1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      if (items[mid].startTimeMs <= posMs) {
        result = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return result;
  }

  class PlaybackClock {
    constructor() {
      this.anchorPosMs = 0;
      this.anchorPerfMs = 0;
      this.playbackRate = 1.0;
      this.isPlaying = false;
      this.timingOffsetMs = 0;
      this.lastIncomingPos = 0;
    }

    setTimingOffset(offsetMs) {
      this.timingOffsetMs = Number.isFinite(offsetMs) ? offsetMs : 0;
    }

    /**
     * Updates clock from authoritative Chrome/Spotify state.
     * Snaps immediately on play/pause changes or seeks/drift > 250ms.
     */
    sync(positionMs, isPlaying, playbackRate = 1.0, nowPerfMs = 0) {
      const incomingPos = Math.max(0, Number(positionMs) || 0);
      const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1.0;
      const currentPos = this.getPositionMs(nowPerfMs) - this.timingOffsetMs;

      const stateChanged = Boolean(isPlaying) !== this.isPlaying;
      const driftMs = Math.abs(incomingPos - currentPos);
      const staleZero = this.isPlaying && isPlaying && incomingPos === 0 && this.lastIncomingPos === 0 && currentPos > 1500;

      if (!staleZero && (stateChanged || !this.isPlaying || driftMs > DRIFT_SNAP_THRESHOLD_MS)) {
        this.anchorPosMs = incomingPos;
        this.anchorPerfMs = nowPerfMs;
      }

      this.lastIncomingPos = incomingPos;
      this.isPlaying = Boolean(isPlaying);
      this.playbackRate = rate;
    }

    reset() {
      this.anchorPosMs = 0;
      this.anchorPerfMs = 0;
      this.playbackRate = 1.0;
      this.isPlaying = false;
      this.lastIncomingPos = 0;
    }

    getPositionMs(nowPerfMs = 0) {
      if (!this.isPlaying) {
        return Math.max(0, Math.round(this.anchorPosMs + this.timingOffsetMs));
      }
      const elapsed = Math.max(0, nowPerfMs - this.anchorPerfMs) * this.playbackRate;
      return Math.max(0, Math.round(this.anchorPosMs + elapsed + this.timingOffsetMs));
    }
  }

  return {
    DRIFT_SNAP_THRESHOLD_MS,
    findActiveIndex,
    PlaybackClock
  };
});

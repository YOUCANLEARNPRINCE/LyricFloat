'use strict';

const http = require('http');
const https = require('https');
const { EventEmitter } = require('events');

const RADIO_STATIONS = {
  english: [
    { id: 'en-capital', name: 'Capital UK', url: 'https://media-ssl.musicradio.com/CapitalUK', label: 'English Hits' },
    { id: 'en-heart80s', name: 'Heart 80s', url: 'https://media-ssl.musicradio.com/Heart80sMP3', label: 'English Classics' },
    { id: 'en-vinyl', name: 'Classic Vinyl HD', url: 'https://icecast.walmradio.com:8443/classic', label: 'English Vinyl' }
  ],
  hindi: [
    { id: 'hi-gold', name: 'Hindi Gold Radio', url: 'https://azuracast.vibesounds.in:8010/radio.mp3', label: 'Hindi Gold' },
    { id: 'hi-purane', name: 'Bollywood Gaane Purane', url: 'https://stream.zeno.fm/6n6ewddtad0uv', label: 'Hindi Retro' },
    { id: 'hi-kishore', name: 'Hits Of Kishore Kumar', url: 'https://stream.zeno.fm/0ghtfp8ztm0uv', label: 'Hindi Evergreen' },
    { id: 'hi-big927', name: 'BIG 92.7 FM', url: 'https://stream.zeno.fm/dbstwo3dvhhtv', label: 'Hindi FM' }
  ],
  gujarati: [
    { id: 'gu-rangilo', name: 'Rangilo Gujarat 24/7', url: 'http://s9.voscast.com:7402/stream', label: 'Gujarati 24/7' },
    { id: 'gu-mix', name: 'Desi & Gujarati Mix', url: 'https://stream.zeno.fm/8ty8szwpwfeuv', label: 'Gujarati / Desi' }
  ]
};

const CATEGORY_LABELS = {
  english: 'English',
  hindi: 'Hindi',
  gujarati: 'Gujarati'
};

function parseIcyStreamTitle(rawTitle, station) {
  const clean = String(rawTitle || '').trim();
  if (!clean || clean.length < 3) return null;
  const lower = clean.toLowerCase();
  if (lower === 'unknown' || lower.includes('stream') && lower.length < 14) return null;

  const dashIdx = clean.indexOf(' - ');
  if (dashIdx > 0 && dashIdx < clean.length - 3) {
    return {
      artist: clean.slice(0, dashIdx).trim(),
      title: clean.slice(dashIdx + 3).trim()
    };
  }
  return {
    artist: station.name,
    title: clean
  };
}

class RadioService extends EventEmitter {
  constructor() {
    super();
    this.category = 'english';
    this.stationIdx = 0;
    this.isPlaying = false;
    this.active = false;
    this.currentMeta = null; // { title, artist }
    this.icyReq = null;
    this.icyTimer = null;
  }

  getStations(cat = this.category) {
    return RADIO_STATIONS[cat] || RADIO_STATIONS.english;
  }

  getCurrentStation() {
    const list = this.getStations();
    return list[this.stationIdx % list.length];
  }

  getState() {
    const station = this.getCurrentStation();
    const catLabel = CATEGORY_LABELS[this.category] || 'English';
    const trackTitle = (this.currentMeta && this.currentMeta.title) || station.name;
    const trackArtist = (this.currentMeta && this.currentMeta.artist) || `24/7 ${catLabel} Radio`;
    return {
      active: this.active,
      isPlaying: this.isPlaying,
      category: this.category,
      categoryLabel: catLabel,
      station,
      title: trackTitle,
      artist: trackArtist,
      album: `${station.name} (${catLabel} Live)`,
      durationMs: 0,
      positionMs: 0,
      playbackRate: 1.0,
      source: 'lyricfloat-radio'
    };
  }

  start(category = this.category) {
    const validCat = RADIO_STATIONS[category] ? category : 'english';
    this.category = validCat;
    this.stationIdx = 0;
    this.active = true;
    this.isPlaying = true;
    this.currentMeta = null;
    this.emitState();
    this.startIcyMonitor();
  }

  stop() {
    this.active = false;
    this.isPlaying = false;
    this.currentMeta = null;
    this.stopIcyMonitor();
    this.emitState();
  }

  setPlaying(playing) {
    if (!this.active && playing) {
      this.start(this.category);
      return;
    }
    this.isPlaying = Boolean(playing);
    if (this.isPlaying) {
      this.startIcyMonitor();
    } else {
      this.stopIcyMonitor();
    }
    this.emitState();
  }

  togglePlay() {
    this.setPlaying(!this.isPlaying);
  }

  setCategory(category) {
    const validCat = RADIO_STATIONS[category] ? category : 'english';
    if (validCat === this.category && this.active && this.isPlaying) return;
    this.category = validCat;
    this.stationIdx = 0;
    this.active = true;
    this.isPlaying = true;
    this.currentMeta = null;
    this.emitState();
    this.startIcyMonitor();
  }

  nextStation() {
    const list = this.getStations();
    this.stationIdx = (this.stationIdx + 1) % list.length;
    this.active = true;
    this.isPlaying = true;
    this.currentMeta = null;
    this.emitState();
    this.startIcyMonitor();
  }

  prevStation() {
    const list = this.getStations();
    this.stationIdx = (this.stationIdx - 1 + list.length) % list.length;
    this.active = true;
    this.isPlaying = true;
    this.currentMeta = null;
    this.emitState();
    this.startIcyMonitor();
  }

  emitState() {
    this.emit('state', this.getState());
  }

  stopIcyMonitor() {
    if (this.icyTimer) {
      clearTimeout(this.icyTimer);
      this.icyTimer = null;
    }
    if (this.icyReq) {
      try { this.icyReq.destroy(); } catch {}
      this.icyReq = null;
    }
  }

  startIcyMonitor() {
    this.stopIcyMonitor();
    if (!this.active || !this.isPlaying) return;
    const station = this.getCurrentStation();
    this.probeIcyOnce(station, 0);
  }

  probeIcyOnce(station, redirectCount) {
    if (!this.active || !this.isPlaying || redirectCount > 3) return;
    const current = this.getCurrentStation();
    if (current.id !== station.id) return;

    try {
      const parsedUrl = new URL(station.url);
      const client = parsedUrl.protocol === 'https:' ? https : http;
      const req = client.get(
        station.url,
        {
          headers: {
            'Icy-MetaData': '1',
            'User-Agent': 'LyricFloat/1.0'
          },
          timeout: 8000
        },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            req.destroy();
            const nextUrl = new URL(res.headers.location, station.url).toString();
            this.probeIcyOnce({ ...station, url: nextUrl }, redirectCount + 1);
            return;
          }

          const metaInt = parseInt(res.headers['icy-metaint'], 10);
          if (!Number.isFinite(metaInt) || metaInt <= 0) {
            req.destroy();
            return;
          }

          let audioBytesRead = 0;
          let readingMetaLen = false;
          let metaBytesRemaining = 0;
          let metaBuf = [];

          res.on('data', (chunk) => {
            if (!this.active || !this.isPlaying || this.getCurrentStation().id !== station.id) {
              req.destroy();
              return;
            }
            let idx = 0;
            while (idx < chunk.length) {
              if (!readingMetaLen && metaBytesRemaining === 0) {
                const toAudio = Math.min(chunk.length - idx, metaInt - audioBytesRead);
                audioBytesRead += toAudio;
                idx += toAudio;
                if (audioBytesRead >= metaInt) {
                  audioBytesRead = 0;
                  readingMetaLen = true;
                }
              } else if (readingMetaLen) {
                metaBytesRemaining = chunk[idx] * 16;
                idx += 1;
                readingMetaLen = false;
                metaBuf = [];
                if (metaBytesRemaining === 0) {
                  // Empty ICY block; keep reading or schedule next poll cleanly
                  req.destroy();
                  this.scheduleNextIcyPoll();
                  return;
                }
              } else {
                const take = Math.min(chunk.length - idx, metaBytesRemaining);
                metaBuf.push(chunk.subarray(idx, idx + take));
                idx += take;
                metaBytesRemaining -= take;
                if (metaBytesRemaining === 0) {
                  const raw = Buffer.concat(metaBuf).toString('utf8').replace(/\0+$/, '');
                  const m = /StreamTitle='([^']*)'/i.exec(raw);
                  if (m && m[1]) {
                    const parsed = parseIcyStreamTitle(m[1], station);
                    if (
                      parsed &&
                      (!this.currentMeta || this.currentMeta.title !== parsed.title || this.currentMeta.artist !== parsed.artist)
                    ) {
                      this.currentMeta = parsed;
                      this.emitState();
                    }
                  }
                  req.destroy();
                  this.scheduleNextIcyPoll();
                  return;
                }
              }
            }
          });

          res.on('error', () => {
            req.destroy();
          });
        }
      );

      req.on('error', () => {});
      req.on('timeout', () => {
        try { req.destroy(); } catch {}
      });
      this.icyReq = req;
    } catch {}
  }

  scheduleNextIcyPoll() {
    if (!this.active || !this.isPlaying) return;
    if (this.icyTimer) clearTimeout(this.icyTimer);
    this.icyTimer = setTimeout(() => {
      this.icyTimer = null;
      this.startIcyMonitor();
    }, 15000);
    if (this.icyTimer.unref) this.icyTimer.unref();
  }
}

module.exports = {
  RADIO_STATIONS,
  CATEGORY_LABELS,
  RadioService
};

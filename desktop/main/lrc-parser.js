'use strict';

const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_RE = /^\[[a-zA-Z]+:.*\]$/;
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>([^<]*)/g;

function toMs(minStr, secStr, fracStr) {
  const min = Number(minStr);
  const sec = Number(secStr);
  let fracMs = 0;
  if (fracStr) {
    if (fracStr.length === 1) fracMs = Number(fracStr) * 100;
    else if (fracStr.length === 2) fracMs = Number(fracStr) * 10;
    else fracMs = Number(fracStr.slice(0, 3));
  }
  return (min * 60 + sec) * 1000 + fracMs;
}

/**
 * Parses Enhanced LRC inline word timestamps if present.
 * Returns null if no <MM:SS.xx> tags exist (never fabricates word timings).
 * @param {string} rawText
 * @param {number} offsetMs
 * @returns {{ plainText: string, words: Array<{startTimeMs: number, endTimeMs: number, text: string}> } | null}
 */
function parseEnhancedWords(rawText, offsetMs) {
  WORD_TAG_RE.lastIndex = 0;
  const matches = [];
  let match;

  while ((match = WORD_TAG_RE.exec(rawText)) !== null) {
    const startTimeMs = Math.max(0, toMs(match[1], match[2], match[3]) + offsetMs);
    const wordText = match[4].trim();
    if (wordText.length > 0) {
      matches.push({ startTimeMs, endTimeMs: startTimeMs, text: wordText });
    }
  }

  if (matches.length === 0) {
    return null;
  }

  for (let i = 0; i < matches.length - 1; i++) {
    matches[i].endTimeMs = Math.max(matches[i].startTimeMs, matches[i + 1].startTimeMs);
  }

  return {
    plainText: matches.map((w) => w.text).join(' '),
    words: matches
  };
}

/**
 * Parses standard LRC or Enhanced LRC text into sorted lyric lines.
 * @param {string} lrcText
 * @param {number} [trackDurationMs=0]
 * @returns {{ syncType: 'word'|'line', lines: Array<{startTimeMs: number, endTimeMs: number, text: string, words: Array|null}> }}
 */
function parseLrc(lrcText, trackDurationMs = 0) {
  if (!lrcText || typeof lrcText !== 'string') {
    return { syncType: 'line', lines: [] };
  }

  const rawLines = lrcText.split(/\r?\n/);
  let offsetMs = 0;
  const parsed = [];
  let hasAnyWordSync = false;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = OFFSET_TAG_RE.exec(trimmed);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]) || 0;
      continue;
    }

    LINE_TAG_RE.lastIndex = 0;
    const timestamps = [];
    let lastTagEnd = 0;
    let m;

    while ((m = LINE_TAG_RE.exec(trimmed)) !== null) {
      timestamps.push(Math.max(0, toMs(m[1], m[2], m[3]) + offsetMs));
      lastTagEnd = LINE_TAG_RE.lastIndex;
    }

    if (timestamps.length === 0) {
      if (META_TAG_RE.test(trimmed)) continue;
      continue;
    }

    const content = trimmed.slice(lastTagEnd).trim();
    const enhanced = parseEnhancedWords(content, offsetMs);
    const text = enhanced ? enhanced.plainText : content;
    if (!text) continue;

    if (enhanced) {
      hasAnyWordSync = true;
    }

    for (const startTimeMs of timestamps) {
      parsed.push({
        startTimeMs,
        endTimeMs: startTimeMs,
        text,
        words: enhanced ? enhanced.words.map((w) => ({ ...w })) : null
      });
    }
  }

  parsed.sort((a, b) => a.startTimeMs - b.startTimeMs);

  for (let i = 0; i < parsed.length; i++) {
    const nextStart = i < parsed.length - 1
      ? parsed[i + 1].startTimeMs
      : Math.max(parsed[i].startTimeMs, trackDurationMs || parsed[i].startTimeMs + 5000);
    parsed[i].endTimeMs = Math.max(parsed[i].startTimeMs, nextStart);

    if (parsed[i].words && parsed[i].words.length > 0) {
      const lastWord = parsed[i].words[parsed[i].words.length - 1];
      lastWord.endTimeMs = Math.max(lastWord.startTimeMs, parsed[i].endTimeMs);
    }
  }

  const grouped = coalesceWordLinesToPhrases(parsed);
  const finalWordSync = hasAnyWordSync || grouped.some((l) => Array.isArray(l.words) && l.words.length > 0);

  return {
    syncType: finalWordSync ? 'word' : 'line',
    lines: grouped
  };
}

/**
 * Some LRCLIB submissions put one word per `[MM:SS.xx]` line.
 * If >= 65% of lines are single-word tokens, coalesce them into readable phrases
 * while preserving exact per-word `startTimeMs` / `endTimeMs` in `words[]`.
 */
function coalesceWordLinesToPhrases(lines) {
  if (!Array.isArray(lines) || lines.length < 6) return lines;
  // Skip if lines already contain word-level arrays
  if (lines.some((l) => Array.isArray(l.words) && l.words.length > 0)) return lines;

  let singleWordCount = 0;
  for (const l of lines) {
    const wc = String(l.text || '').trim().split(/\s+/).filter(Boolean).length;
    if (wc <= 1) singleWordCount++;
  }

  if (singleWordCount / lines.length < 0.65) {
    return lines;
  }

  const phrases = [];
  let bucket = [];
  let charLen = 0;

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    phrases.push({
      startTimeMs: first.startTimeMs,
      endTimeMs: last.endTimeMs,
      text: bucket.map((b) => b.text).join(' '),
      words: bucket.map((b) => ({
        startTimeMs: b.startTimeMs,
        endTimeMs: b.endTimeMs,
        text: b.text
      }))
    });
    bucket = [];
    charLen = 0;
  };

  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    const txt = String(cur.text || '').trim();
    if (!txt) continue;

    const prev = bucket.length > 0 ? bucket[bucket.length - 1] : null;
    const gapMs = prev ? cur.startTimeMs - prev.startTimeMs : 0;

    if (prev && (gapMs > 1100 || bucket.length >= 7 || charLen + txt.length + 1 > 40)) {
      flushBucket();
    }

    bucket.push({ startTimeMs: cur.startTimeMs, endTimeMs: cur.endTimeMs, text: txt });
    charLen += (charLen > 0 ? 1 : 0) + txt.length;

    // Also break naturally on sentence-ending punctuation
    if (/[.!?]$/.test(txt) && bucket.length >= 3) {
      flushBucket();
    }
  }
  flushBucket();

  return phrases.length > 0 ? phrases : lines;
}

/**
 * Zero-dependency parser for LRCLIB v2 `lyricsfile` YAML 1.0 word-sync documents.
 * Extracts `lines[].{text, start_ms, end_ms, words[]}`.
 * @param {string} yamlText
 * @param {number} [trackDurationMs=0]
 * @returns {{ syncType: 'word'|'line', lines: Array<{startTimeMs: number, endTimeMs: number, text: string, words: Array|null}> }}
 */
function parseLyricsfileYaml(yamlText, trackDurationMs = 0) {
  if (!yamlText || typeof yamlText !== 'string') {
    return { syncType: 'line', lines: [] };
  }

  const lines = [];
  const rawLines = yamlText.split(/\r?\n/);
  let inLinesSection = false;
  let currentLine = null;
  let inWordsSection = false;
  let currentWord = null;
  let hasAnyWordSync = false;

  const unquote = (v) => {
    const t = v.trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
    }
    return t;
  };

  const flushWord = () => {
    if (currentWord && currentLine && currentWord.text.trim().length > 0 && Number.isFinite(currentWord.startTimeMs)) {
      currentLine.words.push({
        startTimeMs: currentWord.startTimeMs,
        endTimeMs: Number.isFinite(currentWord.endTimeMs) ? currentWord.endTimeMs : currentWord.startTimeMs,
        text: currentWord.text.trim()
      });
    }
    currentWord = null;
  };

  const flushLine = () => {
    flushWord();
    if (currentLine && currentLine.text.trim().length > 0 && Number.isFinite(currentLine.startTimeMs)) {
      if (currentLine.words.length > 0) {
        hasAnyWordSync = true;
        currentLine.words.sort((a, b) => a.startTimeMs - b.startTimeMs);
        for (let i = 0; i < currentLine.words.length - 1; i++) {
          if (currentLine.words[i].endTimeMs <= currentLine.words[i].startTimeMs) {
            currentLine.words[i].endTimeMs = currentLine.words[i + 1].startTimeMs;
          }
        }
      } else {
        currentLine.words = null;
      }
      lines.push(currentLine);
    }
    currentLine = null;
  };

  for (const raw of rawLines) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;

    if (/^lines:\s*$/.test(raw)) {
      inLinesSection = true;
      continue;
    }
    if (/^[a-zA-Z0-9_]+:/.test(raw) && !raw.startsWith(' ')) {
      if (inLinesSection) {
        flushLine();
        inLinesSection = false;
      }
      continue;
    }
    if (!inLinesSection) continue;

    if (/^\s{2}-\s+/.test(raw)) {
      flushLine();
      inWordsSection = false;
      currentLine = { startTimeMs: NaN, endTimeMs: NaN, text: '', words: [] };
      const kv = raw.replace(/^\s{2}-\s+/, '');
      const colonIdx = kv.indexOf(':');
      if (colonIdx > 0) {
        const k = kv.slice(0, colonIdx).trim();
        const v = kv.slice(colonIdx + 1);
        if (k === 'text') currentLine.text = unquote(v);
        else if (k === 'start_ms') currentLine.startTimeMs = Number(v.trim());
        else if (k === 'end_ms') currentLine.endTimeMs = Number(v.trim());
      }
      continue;
    }

    if (!currentLine) continue;

    if (/^\s{4}words:\s*$/.test(raw)) {
      inWordsSection = true;
      continue;
    }

    if (inWordsSection && /^\s{6}-\s+/.test(raw)) {
      flushWord();
      currentWord = { startTimeMs: NaN, endTimeMs: NaN, text: '' };
      const kv = raw.replace(/^\s{6}-\s+/, '');
      const colonIdx = kv.indexOf(':');
      if (colonIdx > 0) {
        const k = kv.slice(0, colonIdx).trim();
        const v = kv.slice(colonIdx + 1);
        if (k === 'text') currentWord.text = unquote(v);
        else if (k === 'start_ms') currentWord.startTimeMs = Number(v.trim());
        else if (k === 'end_ms') currentWord.endTimeMs = Number(v.trim());
      }
      continue;
    }

    if (inWordsSection && currentWord && /^\s{8}[a-zA-Z0-9_]+:/.test(raw)) {
      const colonIdx = raw.indexOf(':');
      const k = raw.slice(0, colonIdx).trim();
      const v = raw.slice(colonIdx + 1);
      if (k === 'text') currentWord.text = unquote(v);
      else if (k === 'start_ms') currentWord.startTimeMs = Number(v.trim());
      else if (k === 'end_ms') currentWord.endTimeMs = Number(v.trim());
      continue;
    }

    if (/^\s{4}[a-zA-Z0-9_]+:/.test(raw)) {
      inWordsSection = false;
      const colonIdx = raw.indexOf(':');
      const k = raw.slice(0, colonIdx).trim();
      const v = raw.slice(colonIdx + 1);
      if (k === 'text') currentLine.text = unquote(v);
      else if (k === 'start_ms') currentLine.startTimeMs = Number(v.trim());
      else if (k === 'end_ms') currentLine.endTimeMs = Number(v.trim());
    }
  }

  flushLine();
  lines.sort((a, b) => a.startTimeMs - b.startTimeMs);

  for (let i = 0; i < lines.length; i++) {
    if (!Number.isFinite(lines[i].endTimeMs)) {
      const nextStart = i < lines.length - 1
        ? lines[i + 1].startTimeMs
        : Math.max(lines[i].startTimeMs, trackDurationMs || lines[i].startTimeMs + 5000);
      lines[i].endTimeMs = Math.max(lines[i].startTimeMs, nextStart);
    }
  }

  return {
    syncType: hasAnyWordSync ? 'word' : 'line',
    lines
  };
}

function formatMsToLrcTag(ms, bracket = '[') {
  const clamped = Math.max(0, Math.round(Number(ms) || 0));
  const min = Math.floor(clamped / 60000);
  const sec = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  const close = bracket === '<' ? '>' : ']';
  return `${bracket}${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}${close}`;
}

/**
 * Serializes parsed lyric lines back into editable LRC / Enhanced LRC text.
 * @param {Array<{startTimeMs: number, text: string, words?: Array<{startTimeMs: number, text: string}>|null}>} lines
 * @returns {string}
 */
function serializeLinesToLrc(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines
    .map((line) => {
      const lineTag = formatMsToLrcTag(line.startTimeMs, '[');
      if (Array.isArray(line.words) && line.words.length > 0) {
        const wordPart = line.words
          .map((w) => `${formatMsToLrcTag(w.startTimeMs, '<')}${w.text}`)
          .join(' ');
        return `${lineTag} ${wordPart}`;
      }
      return `${lineTag} ${line.text}`;
    })
    .join('\n');
}

module.exports = {
  parseLrc,
  parseEnhancedWords,
  parseLyricsfileYaml,
  coalesceWordLinesToPhrases,
  formatMsToLrcTag,
  serializeLinesToLrc
};

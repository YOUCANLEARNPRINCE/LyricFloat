'use strict';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};
const MAX_CANDIDATES = 5;

/** Video ids from a results page. Real results only: the page also lists Shorts and adverts. */
function parseVideoIds(html) {
  const ids = new Set();
  for (const m of String(html).matchAll(/"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g)) ids.add(m[1]);
  return [...ids].slice(0, MAX_CANDIDATES);
}

async function findVideos(query, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await fetchImpl(url, { signal: controller.signal, headers: HEADERS });
    return res.ok ? parseVideoIds(await res.text()) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { findVideos, parseVideoIds };

// Shared Web Crypto HMAC-SHA256 session & cookie utilities for Cloudflare Pages Functions
const SESSION_COOKIE = 'lf_admin_session';
const OAUTH_STATE_COOKIE = 'lf_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 8; // 8 hours

function toBase64Url(bytes) {
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(secret, data) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return toBase64Url(new Uint8Array(sig));
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

export function buildCookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearCookie(name) {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export async function createSessionToken(secret, payload) {
  const data = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC
  };
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(data)));
  const sig = await hmacSign(secret, body);
  return `${body}.${sig}`;
}

export async function verifySession(request, env) {
  if (!env || !env.SESSION_SECRET) return null;
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || !token.includes('.')) return null;

  const [body, sig] = token.split('.');
  const expected = await hmacSign(env.SESSION_SECRET, body);
  if (!timingSafeEqual(sig, expected)) return null;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    const allowedOwner = (env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE').toLowerCase();
    if (!parsed.login || parsed.login.toLowerCase() !== allowedOwner) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  });
}

export { SESSION_COOKIE, OAUTH_STATE_COOKIE, SESSION_TTL_SEC };

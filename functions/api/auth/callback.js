import {
  buildCookie,
  clearCookie,
  createSessionToken,
  jsonResponse,
  OAUTH_STATE_COOKIE,
  parseCookies,
  SESSION_COOKIE,
  SESSION_TTL_SEC
} from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_SECRET) {
    return jsonResponse({ error: 'Server OAuth environment not configured.' }, 503);
  }

  const url = new URL(request.url);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const cookies = parseCookies(request);
  const savedState = cookies[OAUTH_STATE_COOKIE] || '';

  if (!code || !state || !savedState || state !== savedState) {
    return jsonResponse({ error: 'Invalid or expired OAuth CSRF state.' }, 400);
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code
    })
  });
  const tokenJson = await tokenRes.json();
  if (!tokenJson.access_token) {
    return jsonResponse({ error: 'GitHub OAuth token exchange failed.' }, 401);
  }

  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      'User-Agent': 'LyricFloat-Admin-ControlPlane',
      Accept: 'application/vnd.github+json'
    }
  });
  if (!userRes.ok) {
    return jsonResponse({ error: 'Failed to verify GitHub user identity.' }, 401);
  }
  const user = await userRes.json();
  const allowedOwner = (env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE').toLowerCase();
  if (!user.login || user.login.toLowerCase() !== allowedOwner) {
    return jsonResponse({ error: 'Forbidden: account is not authorized for LyricFloat Admin.' }, 403);
  }

  const sessionToken = await createSessionToken(env.SESSION_SECRET, {
    login: user.login,
    avatarUrl: user.avatar_url || '',
    ghToken: tokenJson.access_token
  });

  const headers = new Headers();
  headers.append('Location', `${url.origin}/admin/`);
  headers.append('Set-Cookie', buildCookie(SESSION_COOKIE, sessionToken, SESSION_TTL_SEC));
  headers.append('Set-Cookie', clearCookie(OAUTH_STATE_COOKIE));
  headers.set('Cache-Control', 'no-store');

  return new Response(null, { status: 302, headers });
}

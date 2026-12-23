import { buildCookie, jsonResponse, OAUTH_STATE_COOKIE } from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  if (!env.GITHUB_CLIENT_ID || !env.SESSION_SECRET) {
    return jsonResponse(
      { error: 'OAuth not configured. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, and SESSION_SECRET in Cloudflare Pages env.' },
      503
    );
  }

  const stateBytes = new Uint8Array(24);
  crypto.getRandomValues(stateBytes);
  const state = Array.from(stateBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const origin = new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/callback`;
  const authUrl = new URL('https://github.com/login/oauth/authorize');
  authUrl.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'repo workflow read:user');
  authUrl.searchParams.set('state', state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': buildCookie(OAUTH_STATE_COOKIE, state, 600),
      'Cache-Control': 'no-store'
    }
  });
}

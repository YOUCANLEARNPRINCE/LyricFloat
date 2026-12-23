import { jsonResponse, verifySession } from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const session = await verifySession(request, env);
  if (!session) {
    return jsonResponse({ authenticated: false }, 200);
  }
  return jsonResponse({
    authenticated: true,
    user: {
      login: session.login,
      avatarUrl: session.avatarUrl || ''
    }
  });
}

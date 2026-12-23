import { clearCookie, jsonResponse, SESSION_COOKIE } from '../_lib/auth.js';

export async function onRequestPost() {
  return jsonResponse(
    { ok: true },
    200,
    { 'Set-Cookie': clearCookie(SESSION_COOKIE) }
  );
}

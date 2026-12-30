import { jsonResponse, verifySession } from './_lib/auth.js';

const FILE_PATH = 'docs/data/site-data.json';

function validateSiteData(data) {
  if (!data || typeof data !== 'object') return 'Payload must be a JSON object.';
  if (!data.release || typeof data.release.version !== 'string') return 'Missing release.version.';
  if (!Array.isArray(data.release.downloads)) return 'release.downloads must be an array.';
  if (!data.banner || typeof data.banner.enabled !== 'boolean') return 'Missing banner.enabled boolean.';
  if (!Array.isArray(data.gallery)) return 'gallery must be an array.';
  return null;
}

export async function onRequestGet({ request, env }) {
  const session = await verifySession(request, env);
  if (!session) return jsonResponse({ error: 'Unauthorized' }, 401);

  const owner = env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE';
  const repo = env.GITHUB_REPO_NAME || 'LyricFloat';
  const branch = env.GITHUB_DEFAULT_BRANCH || 'main';

  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${FILE_PATH}?ref=${branch}`, {
    headers: {
      Authorization: `Bearer ${session.ghToken}`,
      'User-Agent': 'LyricFloat-Admin-ControlPlane',
      Accept: 'application/vnd.github+json'
    }
  });
  if (!res.ok) return jsonResponse({ error: 'Failed to load site-data.json from GitHub.' }, res.status);

  const file = await res.json();
  // atob gives bytes, not text: without the UTF-8 step, every save garbles characters like "·"
  const bytes = Uint8Array.from(atob(file.content.replace(/\n/g, '')), (c) => c.charCodeAt(0));
  const decoded = JSON.parse(new TextDecoder().decode(bytes));
  return jsonResponse({ sha: file.sha, data: decoded });
}

export async function onRequestPut({ request, env }) {
  const session = await verifySession(request, env);
  if (!session) return jsonResponse({ error: 'Unauthorized' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const err = validateSiteData(body.data);
  if (err) return jsonResponse({ error: err }, 400);

  const owner = env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE';
  const repo = env.GITHUB_REPO_NAME || 'LyricFloat';
  const branch = env.GITHUB_DEFAULT_BRANCH || 'main';
  const commitMsg = typeof body.message === 'string' && body.message.trim()
    ? body.message.trim().slice(0, 140)
    : `chore(admin): update site-data.json (${body.data.release.version})`;

  const nextData = { ...body.data, updatedAt: new Date().toISOString() };
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(nextData, null, 2) + '\n')));

  const putRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${FILE_PATH}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${session.ghToken}`,
      'User-Agent': 'LyricFloat-Admin-ControlPlane',
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: commitMsg,
      content: encoded,
      sha: body.sha,
      branch
    })
  });

  const putJson = await putRes.json();
  if (!putRes.ok) {
    return jsonResponse({ error: putJson.message || 'GitHub commit failed.' }, putRes.status);
  }
  return jsonResponse({
    ok: true,
    sha: putJson.content && putJson.content.sha,
    commitUrl: putJson.commit && putJson.commit.html_url
  });
}

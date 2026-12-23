import { jsonResponse, verifySession } from './_lib/auth.js';

const ALLOWED_WORKFLOWS = new Set(['release.yml']);

export async function onRequestGet({ request, env }) {
  const session = await verifySession(request, env);
  if (!session) return jsonResponse({ error: 'Unauthorized' }, 401);

  const owner = env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE';
  const repo = env.GITHUB_REPO_NAME || 'LyricFloat';

  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/runs?per_page=8`, {
    headers: {
      Authorization: `Bearer ${session.ghToken}`,
      'User-Agent': 'LyricFloat-Admin-ControlPlane',
      Accept: 'application/vnd.github+json'
    }
  });
  if (!res.ok) return jsonResponse({ error: 'Failed to fetch workflow runs.' }, res.status);

  const json = await res.json();
  const runs = (json.workflow_runs || []).map((r) => ({
    id: r.id,
    name: r.name,
    branch: r.head_branch,
    status: r.status,
    conclusion: r.conclusion,
    createdAt: r.created_at,
    url: r.html_url
  }));
  return jsonResponse({ runs });
}

export async function onRequestPost({ request, env }) {
  const session = await verifySession(request, env);
  if (!session) return jsonResponse({ error: 'Unauthorized' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const workflow = String(body.workflow || 'release.yml');
  const ref = String(body.ref || env.GITHUB_DEFAULT_BRANCH || 'main');
  if (!ALLOWED_WORKFLOWS.has(workflow)) {
    return jsonResponse({ error: 'Workflow not permitted.' }, 400);
  }

  const owner = env.GITHUB_REPO_OWNER || 'YOUCANLEARNPRINCE';
  const repo = env.GITHUB_REPO_NAME || 'LyricFloat';

  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.ghToken}`,
      'User-Agent': 'LyricFloat-Admin-ControlPlane',
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ref })
  });

  if (!res.ok) {
    const errText = await res.text();
    return jsonResponse({ error: errText || 'Failed to dispatch workflow.' }, res.status);
  }
  return jsonResponse({ ok: true, workflow, ref });
}

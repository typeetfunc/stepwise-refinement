#!/usr/bin/env node
// Local Forgejo integration for the delivery pipeline (see docs/forgejo.md).
//
//   node scripts/forgejo/forgejo.mjs setup                 one-time: repo, bot access, server hook, git remote
//   node scripts/forgejo/forgejo.mjs open-mr <branch>      open a merge request for a pushed branch (idempotent)
//   node scripts/forgejo/forgejo.mjs sync-mrs              open merge requests for every pushed pipeline branch
//   node scripts/forgejo/forgejo.mjs list-mrs [task-id]    list merge requests (optionally of one task)
//   node scripts/forgejo/forgejo.mjs review-comments <task-id>
//                                                          review adapter for /rules-from-review (review.command in
//                                                          .pipeline/config.yml): prints the normalised comment list
//                                                          and writes it to .pipeline/review/<task-id>.json
//   node scripts/forgejo/forgejo.mjs comments <task-id> [--all] [--out <file>]
//                                                          raw review feedback grouped by merge request
//   node scripts/forgejo/forgejo.mjs reply <mr> <comment-id> <text|@file>
//                                                          reply to a review comment (inline: in its thread)
//   node scripts/forgejo/forgejo.mjs comment <mr> <text|@file>
//                                                          post a conversation comment on a merge request
//
// Connection settings: `review.url`, `review.repo`, `review.tokenEnv` in .pipeline/config.yml,
// then environment variables, then ~/.config/forgejo-local/credentials (key=value, never committed):
//   FORGEJO_URL (url), FORGEJO_REPO (owner/name), FORGEJO_TOKEN or the variable named by
//   review.tokenEnv (bot_token: replies are posted as the bot user), FORGEJO_ADMIN_TOKEN (admin_token).

import { readFileSync, existsSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CREDENTIALS = join(homedir(), '.config', 'forgejo-local', 'credentials');
const STEPS = ['rfc', 'event', 'test', 'feature', 'check'];

function loadCredentials() {
  if (!existsSync(CREDENTIALS)) return {};
  return Object.fromEntries(
    readFileSync(CREDENTIALS, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  );
}

// Minimal reader for the `review:` block of .pipeline/config.yml (flat `key: value` lines).
function loadPipelineReview() {
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return {};
  }
  const file = join(root, '.pipeline', 'config.yml');
  if (!existsSync(file)) return {};
  const out = {};
  let inReview = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\S/.test(line)) inReview = /^review:\s*$/.test(line);
    else if (inReview) {
      const m = line.match(/^\s+(\w+):\s*(.*?)\s*(#.*)?$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

const creds = loadCredentials();
const review = loadPipelineReview();
const cfg = {
  url: (review.url || process.env.FORGEJO_URL || creds.url || 'http://localhost:3000').replace(/\/$/, ''),
  repo: review.repo || process.env.FORGEJO_REPO || creds.repo || 'andrii/code-quality-playground',
  token: (review.tokenEnv && process.env[review.tokenEnv]) || process.env.FORGEJO_TOKEN || creds.bot_token,
  adminToken: process.env.FORGEJO_ADMIN_TOKEN || creds.admin_token,
  workPath: process.env.FORGEJO_WORK_PATH || creds.work_path || '/opt/homebrew/var/forgejo',
};

function fail(msg) {
  console.error(`forgejo: ${msg}`);
  process.exit(1);
}

async function api(method, path, body, token = cfg.token) {
  if (!token) fail(`no API token; set FORGEJO_TOKEN or create ${CREDENTIALS}`);
  let res;
  try {
    res = await fetch(`${cfg.url}/api/v1${path}`, {
      method,
      headers: { Authorization: `token ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    fail(`cannot reach ${cfg.url} (${e.cause?.code || e.message}); is it running? brew services start forgejo`);
  }
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status} ${text}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

async function paged(path, token) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const batch = await api('GET', `${path}${sep}limit=50&page=${page}`, undefined, token);
    if (!Array.isArray(batch) || batch.length === 0) break;
    out.push(...batch);
    if (batch.length < 50) break;
  }
  return out;
}

const R = () => `/repos/${cfg.repo}`;

// rfc/X -> main, event/X -> rfc/X, test/X -> event/X, feature/X -> test/X, check/X -> feature/X
function baseFor(branch) {
  const m = branch.match(/^([^/]+)\/(.+)$/);
  if (!m) return 'main';
  const i = STEPS.indexOf(m[1]);
  if (i <= 0) return 'main';
  return `${STEPS[i - 1]}/${m[2]}`;
}

async function branchExists(name) {
  try {
    await api('GET', `${R()}/branches/${encodeURIComponent(name)}`);
    return true;
  } catch (e) {
    if (e.status === 404) return false;
    throw e;
  }
}

async function openMr(branch) {
  if (!branch || branch === 'main') fail('give a branch other than main');
  if (!(await branchExists(branch))) fail(`branch ${branch} is not on Forgejo; push it first`);
  const open = await paged(`${R()}/pulls?state=open`);
  const existing = open.find((p) => p.head.ref === branch);
  if (existing) {
    console.log(`exists  !${existing.number} ${branch} -> ${existing.base.ref}  ${existing.html_url}`);
    return existing;
  }
  let base = baseFor(branch);
  // a merged base is gone from the stack: target its own base (eventually main)
  while (base !== 'main' && !(await branchExists(base))) base = baseFor(base);
  const [step, ...rest] = branch.split('/');
  const task = rest.join('/') || branch;
  const head = (await api('GET', `${R()}/branches/${encodeURIComponent(branch)}`)).commit;
  const title = STEPS.includes(step) ? `${step}(${task}): ${head.message.split('\n')[0]}` : head.message.split('\n')[0];
  const pr = await api('POST', `${R()}/pulls`, {
    head: branch,
    base,
    title,
    body: `Pipeline step \`${step}\` of task \`${task}\`.\n\nBase \`${base}\`: the diff shows only this step's changes.\nOpened automatically on push.`,
  });
  console.log(`opened  !${pr.number} ${branch} -> ${base}  ${pr.html_url}`);
  return pr;
}

async function syncMrs() {
  const branches = await paged(`${R()}/branches`);
  const names = branches.map((b) => b.name).filter((n) => n !== 'main');
  // open in pipeline order so each base exists before its child
  names.sort((a, b) => STEPS.indexOf(a.split('/')[0]) - STEPS.indexOf(b.split('/')[0]));
  for (const n of names) await openMr(n);
}

function taskOf(branch) {
  const m = branch.match(/^([^/]+)\/(.+)$/);
  return m && STEPS.includes(m[1]) ? m[2] : null;
}

async function listMrs(task) {
  const all = await paged(`${R()}/pulls?state=all`);
  return all.filter((p) => !task || taskOf(p.head.ref) === task);
}

async function collectComments(task, { includeBots = false } = {}) {
  const botName = creds.bot_user || 'claude';
  const mrs = (await listMrs(task)).filter((p) => taskOf(p.head.ref) === task && p.head.ref.split('/')[0] !== 'check');
  const result = { task, forge: 'forgejo', repo: `${cfg.url}/${cfg.repo}`, collected_at: new Date().toISOString(), merge_requests: [] };
  for (const p of mrs) {
    const mr = {
      number: p.number,
      branch: p.head.ref,
      base: p.base.ref,
      title: p.title,
      state: p.merged ? 'merged' : p.state,
      url: p.html_url,
      reviews: [],
      comments: [],
    };
    const reviews = await paged(`${R()}/pulls/${p.number}/reviews`);
    for (const rv of reviews) {
      mr.reviews.push({ id: rv.id, user: rv.user?.login, state: rv.state, body: rv.body, submitted_at: rv.submitted_at, url: rv.html_url });
      if (rv.body?.trim()) {
        mr.comments.push({ id: `review-${rv.id}`, kind: 'review', user: rv.user?.login, state: rv.state, body: rv.body, created_at: rv.submitted_at, url: rv.html_url });
      }
      if (rv.comments_count > 0) {
        const inline = await api('GET', `${R()}/pulls/${p.number}/reviews/${rv.id}/comments`);
        for (const c of inline) {
          mr.comments.push({
            id: c.id,
            kind: 'inline',
            review_id: rv.id,
            user: c.user?.login,
            path: c.path,
            line: c.position || c.original_position || null,
            side: c.position ? 'new' : 'old',
            commit: c.commit_id,
            diff_hunk: c.diff_hunk,
            body: c.body,
            resolved: Boolean(c.resolver),
            created_at: c.created_at,
            url: c.html_url,
          });
        }
      }
    }
    const conv = await paged(`${R()}/issues/${p.number}/comments`);
    for (const c of conv) {
      mr.comments.push({ id: c.id, kind: 'conversation', user: c.user?.login, body: c.body, created_at: c.created_at, url: c.html_url });
    }
    if (!includeBots) mr.comments = mr.comments.filter((c) => c.user !== botName);
    mr.comments.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    result.merge_requests.push(mr);
  }
  return result;
}

// Normalised list, contract of /rules-from-review Step 1.
function normalise(data) {
  return [...data.merge_requests].sort((a, b) => a.number - b.number).flatMap((mr) =>
    mr.comments.map((c) => ({
      provider: 'forgejo',
      pr: mr.number,
      branch: mr.branch,
      url: c.url || mr.url,
      id: String(c.id),
      thread: c.kind === 'inline' ? `${c.path}:${c.line}` : c.kind === 'review' ? String(c.id) : `pr-${mr.number}`,
      author: c.user,
      created: c.created_at,
      kind: c.kind,
      file: c.path ?? null,
      line: c.line ?? null,
      diffHunk: c.diff_hunk ?? null,
      body: c.body,
      resolved: c.kind === 'inline' ? c.resolved : false,
      ...(c.state ? { reviewState: c.state } : {}),
    })),
  );
}

function readText(arg) {
  if (arg === undefined) fail('missing text');
  return arg.startsWith('@') ? readFileSync(arg.slice(1), 'utf8') : arg;
}

async function findInline(mr, commentId) {
  const reviews = await paged(`${R()}/pulls/${mr}/reviews`);
  for (const rv of reviews) {
    if (!rv.comments_count) continue;
    const inline = await api('GET', `${R()}/pulls/${mr}/reviews/${rv.id}/comments`);
    const hit = inline.find((c) => String(c.id) === String(commentId));
    if (hit) return hit;
  }
  return null;
}

async function reply(mr, commentId, text) {
  if (String(commentId).startsWith('review-')) return comment(mr, `> ${quote(await reviewBody(mr, commentId.slice(7)))}\n\n${text}`);
  const inline = await findInline(mr, commentId);
  if (inline) {
    // Adding a comment to the original review on the same file and line makes it a reply in
    // that conversation (a new review on the same line would start a separate conversation).
    const pos = inline.position ? { new_position: inline.position } : { old_position: inline.original_position };
    const c = await api('POST', `${R()}/pulls/${mr}/reviews/${inline.pull_request_review_id}/comments`, {
      path: inline.path,
      body: text,
      ...pos,
    });
    console.log(`replied in thread on ${inline.path}:${inline.position || inline.original_position}  ${c.html_url}`);
    return;
  }
  const c = await api('GET', `${R()}/issues/comments/${commentId}`).catch(() => null);
  if (!c) fail(`comment ${commentId} not found on !${mr}`);
  return comment(mr, `> ${quote(c.body)}\n\n${text}`);
}

async function reviewBody(mr, id) {
  return (await api('GET', `${R()}/pulls/${mr}/reviews/${id}`)).body || '';
}

function quote(s) {
  return s.trim().split('\n').slice(0, 6).join('\n> ');
}

async function comment(mr, text) {
  const c = await api('POST', `${R()}/issues/${mr}/comments`, { body: text });
  console.log(`commented  ${c.html_url}`);
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

async function setup() {
  const admin = (path, method = 'GET', body) => api(method, path, body, cfg.adminToken);
  const [owner, name] = cfg.repo.split('/');
  try {
    await admin(`/repos/${cfg.repo}`);
    console.log(`repo    ${cfg.repo} exists`);
  } catch (e) {
    if (e.status !== 404) throw e;
    await admin('/user/repos', 'POST', { name, private: true, default_branch: 'main' });
    console.log(`repo    ${cfg.repo} created`);
  }
  const bot = creds.bot_user || 'claude';
  await admin(`/repos/${cfg.repo}/collaborators/${bot}`, 'PUT', { permission: 'write' });
  console.log(`access  ${bot} has write access`);

  // Server-side hook: Forgejo runs every executable in <repo>.git/hooks/post-receive.d/ after a push.
  const repoDir = join(cfg.workPath, 'data', 'repositories', owner.toLowerCase(), `${name.toLowerCase()}.git`);
  const hookDir = join(repoDir, 'hooks', 'post-receive.d');
  if (existsSync(join(repoDir, 'HEAD'))) {
    mkdirSync(hookDir, { recursive: true });
    const target = join(hookDir, 'zz-open-mr');
    const hook = readFileSync(join(HERE, 'post-receive-open-mr.sh'), 'utf8').replace('__CREDENTIALS__', CREDENTIALS);
    writeFileSync(target, hook);
    chmodSync(target, 0o755);
    console.log(`hook    installed ${target}`);
  } else {
    console.log('hook    repository is empty on the server; push main once, then run setup again');
  }

  // Local git: remote + credential helper (token is read from the credentials file, not stored in .git/config).
  const remoteUrl = `${cfg.url}/${cfg.repo}.git`;
  const remotes = git('remote').split('\n');
  if (remotes.includes('forgejo')) git('remote', 'set-url', 'forgejo', remoteUrl);
  else git('remote', 'add', 'forgejo', remoteUrl);
  // empty first entry resets inherited helpers (e.g. osxkeychain) for this host only
  git('config', '--replace-all', `credential.${cfg.url}.helper`, '');
  git('config', '--add', `credential.${cfg.url}.helper`, `!${join(HERE, 'git-credential.sh')}`);
  git('config', 'push.autoSetupRemote', 'true');
  if (!remotes.includes('origin')) git('config', 'remote.pushDefault', 'forgejo');
  console.log(`git     remote forgejo -> ${remoteUrl}`);
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);

try {
  switch (cmd) {
    case 'setup':
      await setup();
      break;
    case 'open-mr':
      await openMr(args[0]);
      break;
    case 'sync-mrs':
      await syncMrs();
      break;
    case 'list-mrs':
      for (const p of await listMrs(args[0])) console.log(`!${p.number}\t${p.merged ? 'merged' : p.state}\t${p.head.ref} -> ${p.base.ref}\t${p.html_url}`);
      break;
    case 'review-comments': {
      if (!args[0]) fail('usage: review-comments <task-id>');
      const data = await collectComments(args[0]);
      const list = normalise(data);
      const root = git('rev-parse', '--show-toplevel');
      const out = join(root, '.pipeline', 'review', `${args[0]}.json`);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, JSON.stringify(list, null, 2) + '\n');
      console.log(JSON.stringify(list, null, 2));
      for (const mr of data.merge_requests) console.error(`!${mr.number} ${mr.branch}: ${mr.comments.length} comment(s)`);
      if (!data.merge_requests.length) console.error(`no merge requests found for task ${args[0]}`);
      console.error(`wrote ${out}`);
      break;
    }
    case 'comments': {
      if (!args[0] || args[0].startsWith('--')) fail('usage: comments <task-id> [--all] [--out <file>]');
      const data = await collectComments(args[0], { includeBots: flag('--all') });
      const json = JSON.stringify(data, null, 2);
      if (opt('--out')) {
        writeFileSync(opt('--out'), json + '\n');
        console.log(`wrote ${opt('--out')}`);
      } else console.log(json);
      for (const mr of data.merge_requests) console.error(`!${mr.number} ${mr.branch}: ${mr.comments.length} comment(s)`);
      if (!data.merge_requests.length) console.error(`no merge requests found for task ${args[0]}`);
      break;
    }
    case 'reply':
      if (args.length < 3) fail('usage: reply <mr> <comment-id> <text|@file>');
      await reply(args[0], args[1], readText(args[2]));
      break;
    case 'comment':
      if (args.length < 2) fail('usage: comment <mr> <text|@file>');
      await comment(args[0], readText(args[1]));
      break;
    default:
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 27).join('\n').replace(/^\/\/ ?/gm, ''));
      process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  fail(e.message);
}

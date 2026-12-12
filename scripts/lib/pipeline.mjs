// Shared helpers for the pipeline scripts: the steps and their branches, RFC ids,
// catalog resources and ADRs. No dependencies beyond Node itself.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

export const root = new URL('../..', import.meta.url).pathname;

// The steps in order. `commit` is the subject prefix each step's skill uses, so commits made
// before the `Pipeline-Step` trailer existed are still recognised as the agent's.
export const STEPS = [
  { step: 'rfc', branch: (id) => `rfc/${id}`, folder: 'rfcs/', commit: (id) => `rfc(${id}):` },
  { step: 'event', branch: (id) => `event/${id}`, folder: 'events/', commit: (id) => `event(${id}):` },
  { step: 'test', branch: (id) => `test/${id}`, folder: 'tests/', commit: (id) => `test(${id}):` },
  { step: 'feature', branch: (id) => `feature/${id}`, folder: 'source/', commit: (id) => `feat(${id}):` },
  { step: 'check', branch: (id) => `check/${id}`, folder: null, commit: (id) => `chore(${id}):` },
];
export const STEP_NAMES = STEPS.map((s) => s.step);
export const BASE = 'main';

export function files(dir, test) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...files(path, test));
    else if (test(entry, path)) out.push(path);
  }
  return out;
}

export function git(args, opts = {}) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts,
    }).trim();
  } catch {
    return null;
  }
}

// A branch as git can name it: the local one, else the remote-tracking one.
export function resolveBranch(name) {
  for (const ref of [name, `origin/${name}`])
    if (git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])) return ref;
  return null;
}

// The task id and step of the current branch, when it is a pipeline branch (`<step>/<task-id>`).
export function currentStep() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '';
  const m = branch.match(/^([a-z]+)\/(.+)$/);
  if (!m || !STEP_NAMES.includes(m[1])) return null;
  return { step: m[1], task: m[2] };
}

// ---------- RFCs ----------

export function rfcPaths(task) {
  return files(join(root, 'rfcs'), (f) => f.endsWith('.md') && !['README.md', 'TEMPLATE.md'].includes(f)).filter(
    (f) => !task || f.endsWith(`${sep}${task}.md`),
  );
}

export function taskOf(rfcPath) {
  return rfcPath.split(sep).pop().replace(/\.md$/, '');
}

function section(text, heading) {
  const start = text.search(new RegExp(`^## ${heading}\\s*$`, 'm'));
  if (start < 0) return '';
  const rest = text.slice(start).replace(/^.*\n/, '');
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}

function scalar(fm, key) {
  const m = fm.match(new RegExp(`^${key}:\\s*['"]?([^'"#\\n]+?)['"]?\\s*(#.*)?$`, 'm'));
  return m ? m[1].trim() : null;
}

// Ids and tables an RFC defines. Scenarios marked "removed" (a line "@UC-... removed") are skipped.
export function parseRfc(text) {
  const scenarios = new Set();
  const invariants = new Set();
  for (const m of text.matchAll(/^\s*@(UC-[\w-]+?-\d+\.\d+)(\s+removed)?\s*$/gm)) if (!m[2]) scenarios.add(m[1]);
  for (const m of text.matchAll(/^\|\s*(INV-[\w-]+?-\d+)\s*\|/gm)) invariants.add(m[1]);
  const useCases = new Set([...scenarios].map((s) => s.replace(/\.\d+$/, '')));

  // "Event catalog changes": | Action | Type | Id | Version | ...
  const catalogChanges = [];
  for (const line of section(text, 'Event catalog changes').split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 6) continue;
    const [, action, type, id, version] = cells;
    if (!['add', 'change', 'deprecate'].includes(action)) continue;
    catalogChanges.push({ action, type, id: id.replace(/`/g, ''), version: version.replace(/`/g, '') });
  }

  // Sub-task RFCs: `parent: <task-id>` and the parent ids listed under "Parent contract".
  const fm = frontmatter(text);
  const parent = scalar(fm, 'parent');
  const contract = section(text, 'Parent contract');
  const guarantees = new Set([...contract.matchAll(/\b((?:UC|INV)-[\w-]+-\d+(?:\.\d+)?)\b/g)].map((m) => m[1]));

  return { scenarios, invariants, useCases, catalogChanges, parent, guarantees };
}

// ---------- Event catalog ----------

// Every resource page in the catalog (not old versions): { id, version, path, text }.
export function catalogResources(dir = join(root, 'events')) {
  return files(dir, (f, path) => f === 'index.mdx' && !path.includes(`${sep}versioned${sep}`))
    .map((path) => {
      const text = readFileSync(path, 'utf8');
      const fm = frontmatter(text);
      return { id: scalar(fm, 'id'), version: scalar(fm, 'version'), path, fm };
    })
    .filter((r) => r.id);
}

function yamlList(fm, key) {
  const inline = fm.match(new RegExp(`^${key}:\\s*\\[(.*)\\]\\s*$`, 'm'));
  if (inline)
    return inline[1]
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  const block = fm.match(new RegExp(`^${key}:\\s*\\n((?:\\s+-.*\\n?|\\s{4,}.*\\n?)*)`, 'm'));
  return block ? block[1] : null;
}

// The ADR that records an RFC: the catalog page whose frontmatter has `x-rfc: rfcs/<task>.md`.
export function adrFor(task, resources = catalogResources()) {
  const adr = resources.find((r) => scalar(r.fm, 'x-rfc') === `rfcs/${task}.md`);
  if (!adr) return null;
  return { ...adr, useCases: listItems(yamlList(adr.fm, 'x-use-cases')), appliesTo: appliesTo(adr.fm) };
}

function listItems(list) {
  if (Array.isArray(list)) return list;
  if (!list) return [];
  return [...list.matchAll(/^\s*-\s*['"]?([^'"\n]+?)['"]?\s*$/gm)].map((m) => m[1]);
}

// `appliesTo` items are `{ type, id }` maps, keys in either order.
function appliesTo(fm) {
  const block = yamlList(fm, 'appliesTo');
  if (typeof block !== 'string') return [];
  return block
    .split(/^\s*-\s+/m)
    .map((item) => ({ type: scalar(item, '\\s*type'), id: scalar(item, '\\s*id') }))
    .filter((r) => r.type && r.id);
}

// ---------- Tests ----------

// Traceability: every scenario has a `[bb]` and an `[obs]` test, every invariant a property or
// model-based test. Returns the RFCs read, the id counts and what is missing.
export function traceability(task) {
  const rfcs = rfcPaths(task);
  const scenarios = new Set();
  const invariants = new Set();
  for (const rfc of rfcs) {
    const ids = parseRfc(readFileSync(rfc, 'utf8'));
    ids.scenarios.forEach((s) => scenarios.add(s));
    ids.invariants.forEach((i) => invariants.add(i));
  }
  const tests = files(join(root, 'tests'), (f) => f.endsWith('.test.ts'))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
  const missing = [];
  for (const id of [...scenarios].sort())
    for (const kind of ['bb', 'obs'])
      if (!tests.includes(`[${id}][${kind}]`)) missing.push(`${id} has no [${kind}] test`);
  for (const id of [...invariants].sort())
    if (!tests.includes(`[${id}]`)) missing.push(`${id} has no property-based or model-based test`);
  return { rfcs, scenarios, invariants, missing };
}

// ---------- Step branches ----------

// For every step branch of a task: the branch, the branch it was created from (the previous
// step that exists, else main), how many upstream commits it has not merged yet, and its own
// commits, each marked as the agent's (trailer `Pipeline-Step: <step>`, or the step's commit
// subject prefix for older history) or a human edit.
export function stepBranches(task) {
  const out = [];
  let upstream = resolveBranch(BASE);
  for (const s of STEPS) {
    const ref = resolveBranch(s.branch(task));
    if (!ref) {
      out.push({ ...s, name: s.branch(task), ref: null });
      continue;
    }
    const behind = upstream ? Number(git(['rev-list', '--count', `${ref}..${upstream}`]) ?? 0) : 0;
    const range = upstream ? `${upstream}..${ref}` : ref;
    const log =
      git([
        'log',
        '--no-merges',
        '--format=%H%x1f%an%x1f%aI%x1f%s%x1f%(trailers:key=Pipeline-Step,valueonly)%x1e',
        range,
      ]) ?? '';
    const commits = log
      .split('\x1e')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [sha, author, date, subject, trailer] = l.split('\x1f');
        const agent = (trailer ?? '').trim() === s.step || subject.startsWith(s.commit(task));
        return { sha, author, date, subject, agent };
      });
    out.push({ ...s, name: s.branch(task), ref, upstream, behind, commits });
    upstream = ref;
  }
  return out;
}

// Scenario and invariant ids an RFC defines at a ref, and the ids the tests at a ref mention.
export function rfcIdsAt(ref, task) {
  const text = git(['show', `${ref}:rfcs/${task}.md`]);
  return text ? parseRfc(text) : null;
}

export function testIdsAt(ref) {
  const out = git(['grep', '-h', '-o', '-E', '\\[(UC|INV)-[^]]+\\]', ref, '--', 'tests/']) ?? '';
  return new Set(
    out
      .split('\n')
      .map((l) => l.replace(/^\[|\]$/g, ''))
      .filter(Boolean),
  );
}

export function adrUseCasesAt(ref, task) {
  const path = (git(['grep', '-l', `x-rfc: rfcs/${task}.md`, ref, '--', 'events/']) ?? '').split('\n')[0];
  if (!path) return null;
  const text = git(['show', path]);
  if (!text) return null;
  const fm = frontmatter(text);
  return new Set(listItems(yamlList(fm, 'x-use-cases')));
}

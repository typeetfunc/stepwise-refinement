#!/usr/bin/env node
// R-process-001: every pipeline step branch changes only its own folders (CLAUDE.md).
// For each task, compares each step branch with the previous step (rfc with main) and
// fails if a changed file is outside the step's folders. Tool configuration, scripts and
// CI may change only on chore/* and check/* branches.
// Usage: node scripts/step-scope.mjs [task-id ...]   (default: every task with an rfc/ branch)
// Known, accepted exceptions: scripts/step-scope.exceptions.json ({ "<branch>": ["path", ...] }).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const STEPS = [
  { step: 'rfc', base: () => 'main', allowed: [/^rfcs\//] },
  { step: 'event', base: (t) => `rfc/${t}`, allowed: [/^events\//] },
  { step: 'test', base: (t) => `event/${t}`, allowed: [/^tests\//] },
  { step: 'feature', base: (t) => `test/${t}`, allowed: [/^source\//] },
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const root = git('rev-parse', '--show-toplevel');
const exceptionsFile = `${root}/scripts/step-scope.exceptions.json`;
const exceptions = existsSync(exceptionsFile) ? JSON.parse(readFileSync(exceptionsFile, 'utf8')) : {};

const refs = git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes').split('\n').filter(Boolean);
function resolve(branch) {
  if (refs.includes(`refs/heads/${branch}`)) return branch;
  const remote = refs.find((r) => r.startsWith('refs/remotes/') && r.endsWith(`/${branch}`));
  return remote?.replace(/^refs\/remotes\//, '');
}

const tasks = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [...new Set(refs.map((r) => /\/rfc\/(.+)$/.exec(r)?.[1]).filter(Boolean))];

let violations = 0;
for (const task of tasks) {
  for (const { step, base, allowed } of STEPS) {
    const branch = resolve(`${step}/${task}`);
    const baseRef = resolve(base(task));
    if (!branch || !baseRef) continue;
    const accepted = new Set(exceptions[`${step}/${task}`] ?? []);
    const files = git('diff', '--name-only', `${baseRef}...${branch}`).split('\n').filter(Boolean);
    for (const file of files) {
      if (allowed.some((re) => re.test(file)) || accepted.has(file)) continue;
      console.error(
        `  ${step}/${task}: ${file} is outside ${allowed.map((r) => r.source.replace(/[\\^]/g, '')).join(', ')}`,
      );
      violations++;
    }
  }
}
console.log(`step-scope: ${tasks.length} task(s), ${violations} violation(s)`);
if (violations) {
  console.error('R-process-001: change tooling on chore/* or check/* branches; see docs/review-rules.md');
  process.exit(1);
}

#!/usr/bin/env node
// Human edits on a task's step branches, as review input for /rules-from-review.
// A commit on a step branch is the agent's when it carries the trailer `Pipeline-Step: <step>`
// (or, in older history, the step's commit subject prefix such as `test(<task-id>):`); every
// other non-merge commit on that branch is a human edit made at the review gate. A recurring
// edit is the same signal as a recurring review comment: the step's contract or its reference
// files should change, not only this task's output.
//
// Prints the edits in the normalised review-comment format (kind "edit", one entry per changed
// file) and a per-step summary on stderr: the edit curve across the pipeline.
// Usage: node scripts/human-edits.mjs <task-id> [--out <file>]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { git, stepBranches } from './lib/pipeline.mjs';

const args = process.argv.slice(2);
const task = args[0];
if (!task || task.startsWith('--')) {
  console.error('usage: node scripts/human-edits.mjs <task-id> [--out <file>]');
  process.exit(2);
}
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const MAX_HUNK_LINES = 80;

const entries = [];
const summary = [];
for (const s of stepBranches(task)) {
  if (!s.ref) continue;
  const human = s.commits.filter((c) => !c.agent);
  let added = 0;
  let removed = 0;
  for (const c of human) {
    const body = git(['show', '-s', '--format=%B', c.sha]) ?? c.subject;
    const stat = git(['show', '--numstat', '--format=', c.sha]) ?? '';
    for (const line of stat.split('\n').filter(Boolean)) {
      const [a, r, file] = line.split('\t');
      added += Number(a) || 0;
      removed += Number(r) || 0;
      const diff = (git(['show', '--format=', '--unified=3', c.sha, '--', file]) ?? '').split('\n');
      entries.push({
        provider: 'human-edit',
        branch: s.name,
        step: s.step,
        id: `${c.sha.slice(0, 12)}:${file}`,
        thread: c.sha,
        author: c.author,
        created: c.date,
        kind: 'edit',
        file,
        diffHunk: diff.slice(0, MAX_HUNK_LINES).join('\n') + (diff.length > MAX_HUNK_LINES ? '\n… (truncated)' : ''),
        body: body.trim(),
        resolved: false,
      });
    }
  }
  summary.push({ step: s.step, agent: s.commits.length - human.length, human: human.length, added, removed });
}

console.error(`human edits: ${task}`);
for (const r of summary)
  console.error(
    `  ${r.step.padEnd(8)} agent commits ${r.agent}, human commits ${r.human} (+${r.added} -${r.removed} lines)`,
  );

const json = JSON.stringify(entries, null, 2);
if (out) {
  const path = resolve(process.cwd(), out);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, json + '\n');
  console.error(`  written to ${out}`);
} else console.log(json);

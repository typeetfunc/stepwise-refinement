#!/usr/bin/env node
// Which steps of a task are out of date (incremental re-run, as in a multi-pass compiler):
// for every step branch, how many commits of the branch it was created from it has not merged
// yet, which RFC ids the later layers do not cover yet, and how many of its own commits are the
// agent's and how many are human edits (see scripts/human-edits.mjs).
// Usage: node scripts/pipeline-status.mjs <task-id> [--strict]   (--strict: exit 1 when stale)
import { adrUseCasesAt, rfcIdsAt, stepBranches, testIdsAt } from './lib/pipeline.mjs';

const task = process.argv[2];
if (!task || task.startsWith('--')) {
  console.error('usage: node scripts/pipeline-status.mjs <task-id> [--strict]');
  process.exit(2);
}

const steps = stepBranches(task);
const rfcStep = steps.find((s) => s.step === 'rfc');
const rfc = rfcStep.ref ? rfcIdsAt(rfcStep.ref, task) : null;
let stale = false;
let next = null;

console.log(`pipeline status: ${task}\n`);
console.log('step     branch                         behind  agent  human  notes');
for (const s of steps) {
  if (!s.ref) {
    next ??= s.step;
    console.log(`${s.step.padEnd(8)} ${s.name.padEnd(30)} -       -      -      not started`);
    continue;
  }
  const notes = [];
  if (s.behind > 0) {
    stale = true;
    notes.push(`merge ${s.upstream} (${s.behind} new commit${s.behind > 1 ? 's' : ''}) and re-run /${skill(s.step)}`);
  }
  if (rfc && s.step === 'event') {
    const listed = adrUseCasesAt(s.ref, task);
    if (!listed) notes.push('no ADR for the RFC yet');
    else {
      const missing = [...rfc.useCases].filter((u) => !listed.has(u));
      if (missing.length) notes.push(`ADR lacks ${missing.join(', ')}`);
    }
  }
  if (rfc && s.step === 'test') {
    const tested = testIdsAt(s.ref);
    const missing = [...rfc.scenarios, ...rfc.invariants].filter((id) => !tested.has(id));
    if (missing.length) notes.push(`no tests for ${missing.join(', ')}`);
  }
  if (notes.some((n) => n.startsWith('ADR lacks') || n.startsWith('no tests'))) stale = true;
  const agent = s.commits.filter((c) => c.agent).length;
  const human = s.commits.length - agent;
  console.log(
    `${s.step.padEnd(8)} ${s.ref.padEnd(30)} ${String(s.behind).padEnd(7)} ${String(agent).padEnd(6)} ${String(human).padEnd(6)} ${notes.join('; ') || 'up to date'}`,
  );
}

console.log('');
if (stale) console.log('Out of date: re-run the steps above, top to bottom; each one changes only its own folder.');
else if (next) console.log(`Up to date. Next step: /${skill(next)} ${task}`);
else console.log('Up to date.');
if (stale && process.argv.includes('--strict')) process.exit(1);

function skill(step) {
  return {
    rfc: 'rfc-create',
    event: 'events-from-rfc',
    test: 'tests-from-events',
    feature: 'feature-from-tests',
    check: 'rules-from-review',
  }[step];
}

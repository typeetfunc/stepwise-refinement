#!/usr/bin/env node
// Cross-layer verification: checks that each pipeline layer still agrees with the layers above
// it (the "Verify" section of every step's SKILL.md). Runs on the working tree.
//
//   event and later:   the ADR for the RFC exists, its x-use-cases match the RFC use cases,
//                      every resource in "Event catalog changes" exists in events/ with that
//                      version and is listed in the ADR's appliesTo
//   test and later:    traceability (every scenario has [bb] and [obs], every invariant a test)
//   feature and later: every message the RFC adds or changes is referenced in source/
//   any step:          a sub-task RFC (`parent:`) only guarantees ids its parent RFC defines
//
// Usage: node scripts/verify-layers.mjs [task-id] [--stage rfc|event|test|feature|check]
// Without a task id: every RFC in rfcs/. Without --stage: the step of the current branch
// (`<step>/<task-id>`) for that task, `check` (all layers) for every other task.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  STEP_NAMES,
  adrFor,
  catalogResources,
  currentStep,
  files,
  parseRfc,
  rfcPaths,
  root,
  taskOf,
  traceability,
} from './lib/pipeline.mjs';

const args = process.argv.slice(2);
const stageArg = args.includes('--stage') ? args[args.indexOf('--stage') + 1] : null;
const task = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--stage');
if (stageArg && !STEP_NAMES.includes(stageArg)) {
  console.error(`verify: unknown stage "${stageArg}", expected one of ${STEP_NAMES.join(', ')}`);
  process.exit(2);
}

const here = currentStep();
const resources = catalogResources();
const sourceText = files(join(root, 'source'), (f) => /\.(ts|js|mjs|py|go|java|kt|cs)$/.test(f))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');
const MESSAGE_TYPES = new Set(['event', 'command', 'query']);

const problems = [];
const report = (id, layer, text) => problems.push(`${id} [${layer}] ${text}`);
const reached = (stage, step) => STEP_NAMES.indexOf(stage) >= STEP_NAMES.indexOf(step);

const rfcs = rfcPaths(task);
if (task && !rfcs.length) {
  console.error(`verify: no RFC rfcs/${task}.md`);
  process.exit(1);
}

for (const path of rfcs) {
  const id = taskOf(path);
  const stage = stageArg ?? (here?.task === id ? here.step : 'check');
  const rfc = parseRfc(readFileSync(path, 'utf8'));

  if (rfc.parent) {
    const [parentPath] = rfcPaths(rfc.parent);
    if (!parentPath) report(id, 'rfc', `parent RFC rfcs/${rfc.parent}.md not found`);
    else {
      const parent = parseRfc(readFileSync(parentPath, 'utf8'));
      const known = new Set([...parent.scenarios, ...parent.useCases, ...parent.invariants]);
      for (const g of rfc.guarantees)
        if (g.startsWith(`UC-${rfc.parent}-`) || g.startsWith(`INV-${rfc.parent}-`))
          if (!known.has(g)) report(id, 'rfc', `Parent contract names ${g}, which ${rfc.parent} does not define`);
    }
  }

  if (reached(stage, 'event')) {
    const adr = adrFor(id, resources);
    if (!adr) report(id, 'event', `no ADR with "x-rfc: rfcs/${id}.md" in events/`);
    else {
      const listed = new Set(adr.useCases);
      for (const uc of rfc.useCases) if (!listed.has(uc)) report(id, 'event', `ADR x-use-cases lacks ${uc}`);
      for (const uc of listed) if (!rfc.useCases.has(uc)) report(id, 'event', `ADR x-use-cases has ${uc}, not in RFC`);
      const applies = new Set(adr.appliesTo.map((a) => a.id));
      for (const change of rfc.catalogChanges)
        if (!applies.has(change.id)) report(id, 'event', `ADR appliesTo lacks ${change.type} ${change.id}`);
    }
    for (const change of rfc.catalogChanges) {
      if (change.action === 'deprecate') continue;
      const found = resources.filter((r) => r.id === change.id);
      if (!found.length) report(id, 'event', `${change.type} ${change.id} is not in events/`);
      else if (change.version && !found.some((r) => r.version === change.version))
        report(id, 'event', `${change.id} is at ${found.map((r) => r.version).join(', ')}, RFC says ${change.version}`);
    }
  }

  if (reached(stage, 'test')) for (const line of traceability(id).missing) report(id, 'test', line);

  if (reached(stage, 'feature'))
    for (const change of rfc.catalogChanges)
      if (change.action !== 'deprecate' && MESSAGE_TYPES.has(change.type) && !sourceText.includes(change.id))
        report(id, 'feature', `${change.type} ${change.id} from the RFC is not referenced in source/`);
}

console.log(`verify: ${rfcs.length} RFC(s)${stageArg ? `, stage ${stageArg}` : ''}`);
if (problems.length) {
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('verify: ok');

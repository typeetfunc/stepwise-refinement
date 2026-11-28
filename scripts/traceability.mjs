#!/usr/bin/env node
// Traceability check: every RFC scenario id (@UC-<task>-NN.M) has a black-box test
// ("[UC-...][bb]") and an observability test ("[UC-...][obs]"), and every invariant id
// (INV-<task>-NN) has a property-based or model-based test ("[INV-...]").
// Scenarios marked "removed" in the RFC (a line "@UC-... removed") are skipped.
// Usage: node scripts/traceability.mjs [task-id]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const task = process.argv[2];

function files(dir, test) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...files(path, test));
    else if (test(entry)) out.push(path);
  }
  return out;
}

const rfcs = files(join(root, 'rfcs'), (f) => f.endsWith('.md') && !['README.md', 'TEMPLATE.md'].includes(f)).filter(
  (f) => !task || f.endsWith(`/${task}.md`),
);
const scenarios = new Set();
const invariants = new Set();
for (const rfc of rfcs) {
  const text = readFileSync(rfc, 'utf8');
  for (const m of text.matchAll(/^\s*@(UC-[\w-]+?-\d+\.\d+)(\s+removed)?\s*$/gm)) if (!m[2]) scenarios.add(m[1]);
  for (const m of text.matchAll(/^\|\s*(INV-[\w-]+?-\d+)\s*\|/gm)) invariants.add(m[1]);
}

const tests = files(join(root, 'tests'), (f) => f.endsWith('.test.ts'))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');
const missing = [];
for (const id of [...scenarios].sort()) {
  for (const kind of ['bb', 'obs'])
    if (!tests.includes(`[${id}][${kind}]`)) missing.push(`${id} has no [${kind}] test`);
}
for (const id of [...invariants].sort()) {
  if (!tests.includes(`[${id}]`)) missing.push(`${id} has no property-based or model-based test`);
}

console.log(`traceability: ${rfcs.length} RFC(s), ${scenarios.size} scenario(s), ${invariants.size} invariant(s)`);
if (missing.length) {
  for (const line of missing) console.error(`  missing: ${line}`);
  process.exit(1);
}
console.log('traceability: ok');

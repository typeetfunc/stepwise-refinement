#!/usr/bin/env node
// Traceability check: every RFC scenario id (@UC-<task>-NN.M) has a black-box test
// ("[UC-...][bb]") and an observability test ("[UC-...][obs]"), and every invariant id
// (INV-<task>-NN) has a property-based or model-based test ("[INV-...]").
// Scenarios marked "removed" in the RFC (a line "@UC-... removed") are skipped.
// Usage: node scripts/traceability.mjs [task-id]
import { traceability } from './lib/pipeline.mjs';

const { rfcs, scenarios, invariants, missing } = traceability(process.argv[2]);

console.log(`traceability: ${rfcs.length} RFC(s), ${scenarios.size} scenario(s), ${invariants.size} invariant(s)`);
if (missing.length) {
  for (const line of missing) console.error(`  missing: ${line}`);
  process.exit(1);
}
console.log('traceability: ok');

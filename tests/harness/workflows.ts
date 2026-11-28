// Workflow bundles, built once per test run by the global setup instead of once per test
// file (Worker.create with workflowsPath bundles with webpack, 2-5 s each time).
// Add the workflows module of every component here.
import { existsSync } from 'node:fs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bundleWorkflowCode } from '@temporalio/worker';

export const WORKFLOW_MODULES = ['source/installments/src/workflows.ts'];

/** Bundles the existing workflow modules; returns module path -> bundle file path. */
export async function bundleWorkflows(root = process.cwd()): Promise<Record<string, string>> {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-bundles-'));
  const bundles: Record<string, string> = {};
  for (const [i, module] of WORKFLOW_MODULES.entries()) {
    const workflowsPath = resolve(root, module);
    if (!existsSync(workflowsPath)) continue; // component not implemented yet
    const { code } = await bundleWorkflowCode({ workflowsPath, logger: quietLogger });
    const file = join(dir, `bundle-${i}.js`);
    writeFileSync(file, code);
    bundles[module] = file;
  }
  return bundles;
}

const noop = () => undefined;
const quietLogger = { trace: noop, debug: noop, info: noop, warn: noop, error: console.error, log: noop };

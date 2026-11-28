// Contracts come from the event catalog (events/), never copied into tests.
// A message <Name>@<version> is the folder events/**/{events,commands,queries}/<Name>/
// (or its versioned/<version>/ copy) with index.mdx (frontmatter id, version) and schema.json.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import type { ValidateFunction } from 'ajv';

export const CATALOG_DIR = resolve(__dirname, '../../events');
const SKIP = new Set(['node_modules', '.eventcatalog-core', 'dist', 'public', 'fitness']);

export interface CatalogMessage {
  id: string;
  version: string;
  dir: string;
  schema: Record<string, unknown>;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (entry === 'schema.json') out.push(dir);
  }
  return out;
}

function frontmatter(mdx: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---/.exec(mdx)?.[1] ?? '';
  const fields: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const m = /^(\w+):\s*['"]?([^'"#]*?)['"]?\s*$/.exec(line);
    if (m) fields[m[1]!] = m[2]!;
  }
  return fields;
}

export function catalogMessages(root = CATALOG_DIR): CatalogMessage[] {
  return walk(root).map((dir) => {
    const fm = frontmatter(readFileSync(join(dir, 'index.mdx'), 'utf8'));
    return {
      id: fm['id'] ?? '',
      version: fm['version'] ?? '',
      dir,
      schema: JSON.parse(readFileSync(join(dir, 'schema.json'), 'utf8')) as Record<string, unknown>,
    };
  });
}

const cache = new Map<string, ValidateFunction>();

/** Validator for the catalog message `id`@`version`. Throws if the catalog has no such message. */
export function validatorFor(id: string, version: string, root = CATALOG_DIR): ValidateFunction {
  const key = `${root}:${id}@${version}`;
  let validate = cache.get(key);
  if (!validate) {
    const message = catalogMessages(root).find((m) => m.id === id && m.version === version);
    if (!message) throw new Error(`catalog has no message ${id}@${version} under ${root}`);
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const { $schema: _ignored, ...schema } = message.schema;
    validate = ajv.compile(schema);
    cache.set(key, validate);
  }
  return validate;
}

/** Throws with the schema errors if `payload` does not match `id`@`version` from the catalog. */
export function assertMatchesSchema(id: string, version: string, payload: unknown, root = CATALOG_DIR): void {
  const validate = validatorFor(id, version, root);
  if (!validate(payload)) {
    throw new Error(
      `${id}@${version} schema violation: ${JSON.stringify(validate.errors)}\npayload: ${JSON.stringify(payload)}`,
    );
  }
}

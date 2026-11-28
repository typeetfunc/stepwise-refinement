# Repository rules from code review

The single list of rules learned from reviews. Filled in by `/rules-from-review <task-id>`
(step 5 of the pipeline, branch `check/<task-id>`).

- **automated** rules are enforced by a tool; run all of them with the aggregate `check`
  command.
- **agent** rules live in `.claude/rules/<area>.md` and are loaded by Claude Code on every task.

| Id | Rule | Class | Enforcement | Where | Added in |
|----|------|-------|-------------|-------|----------|
| R-source-001 | Retried activities produce the same result: time / ids / random come from the workflow, not the activity | lint + agent | automated (partly) | ESLint `no-restricted-syntax` on `source/**/activities.ts` (`eslint.config.mjs`); `.claude/rules/source.md` | EX-1 |
| R-source-002 | Parse untrusted input inside the instrumented handler; parse failures are 4xx | lint + agent | automated (partly) | ESLint `no-restricted-globals: decodeURIComponent` in `source/`; `.claude/rules/source.md` | EX-1 |
| R-source-003 | Ids are canonical (lower-case UUIDs) right after validation | — | agent rule | `.claude/rules/source.md` | EX-1 |
| R-source-004 | Every buffered input has a size cap (`413`) | — | agent rule | `.claude/rules/source.md` | EX-1 |
| R-source-005 | Start / stop resources as a unit: clean up on failed start, flush telemetry and exit non-zero on failed stop | — | agent rule | `.claude/rules/source.md` | EX-1 |
| R-obs-001 | Span attributes from parsed values; `url.path` is the pathname, never `req.url` | lint | automated | ESLint `no-restricted-syntax` in `source/` (`eslint.config.mjs`); `.claude/rules/observability.md` | EX-1 |
| R-tests-001 | Waiting for a child process handles both `'exit'` and `'error'` | — | agent rule | `.claude/rules/tests.md` | EX-1 |
| R-process-001 | Each pipeline step branch changes only its own folder; tooling only on `chore/*` / `check/*` | docs / process | automated | `scripts/step-scope.mjs` (`npm run step-scope`, in `npm run check`); `.claude/rules/general.md` | EX-1 |

## Not generalised remarks

Remarks that applied only to one task's logic, kept for reference.

### EX-1 (review by the `code-review` skill on MRs !7 and !8)

All 9 remarks were generalised (8 rules; the two shutdown / startup remarks became one
rule, R-source-005). The code of EX-1 was fixed on `check/EX-1`: `requestedAt` passed from
the API through the workflow, `decodePathSegment`, lower-case `planId`, 16 KiB body cap,
startup cleanup and `listen` error handling, telemetry flush on shutdown, `url.path` from the
pathname, `'error'` handling in `with-infra.ts`.

Run all automated rules: `npm run check` (no CI yet).

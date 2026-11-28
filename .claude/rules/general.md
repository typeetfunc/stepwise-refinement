# General rules (from code review)

## R-process-001: Each pipeline step changes only its own folder

`rfc/*` changes `rfcs/`, `event/*` `events/`, `test/*` `tests/`, `feature/*` `source/`.
Tooling (package.json, lock file, tsconfig, linters, Stryker, Vitest config, `.pipeline/`,
scripts, CI) changes only on `chore/*` (for example `chore/pipeline-init`) or `check/*`.
If a later step needs a tooling change, stop and say so, or make it on a `chore/` branch.
Why: the EX-1 feature branch changed tooling silently; reviewers could not see it in the
right merge request.
Automated: `npm run step-scope` (`scripts/step-scope.mjs`, part of `npm run check`);
accepted old violations are listed in `scripts/step-scope.exceptions.json`, never add new ones.

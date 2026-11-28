# Repository guide

Run `/pipeline-init` once per repository (guarded by `.pipeline/initialized`); the stack
and tools it chose are in `.pipeline/config.yml`.

This repository follows a five-step delivery pipeline per task. Each step has a skill in
`.claude/skills/` and its own branch, created from the previous one:

1. `/rfc-create <task-id>` → branch `rfc/<task-id>` → `rfcs/<task-id>.md`
2. `/events-from-rfc <task-id>` → branch `event/<task-id>` → EventCatalog in `events/`
3. `/tests-from-events <task-id>` → branch `test/<task-id>` → integration tests in `tests/`
4. `/feature-from-tests <task-id>` → branch `feature/<task-id>` → code in `source/`
5. `/rules-from-review <task-id>` (after review) → branch `check/<task-id>` → automated checks
   (tool config, scripts, CI) and agent rules in `.claude/rules/`, registry in `docs/review-rules.md`

Each step changes only its own folder. If a later step finds the RFC, the catalog or the
tests wrong, stop and tell the user instead of fixing an earlier step's folder.
Step 5 is the exception: it may touch tool configuration, scripts and CI anywhere, and fix
violations of new rules in this task's code.

Follow the rules in `.claude/rules/` and `docs/review-rules.md`; they come from past reviews.

The event catalog in `events/` is the source of truth for message contracts; every RFC is
also recorded there as an ADR. Every logic change ships with logs, traces and metrics
(`docs/observability-conventions.md`), and every RFC scenario id has a black-box and an
observability test.

@events/AGENTS.md

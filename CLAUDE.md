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

## Which file to read

Load context in layers and stop at the layer the work needs:

| Need | Read |
|------|------|
| What this repository is (always) | this file |
| Which step a request belongs to | the list above; the step's skill is the stage contract |
| What a step reads and checks | the *Inputs* and *Verify* sections of its `SKILL.md` |
| One component's stack and contract | `source/<component>/CONTEXT.md` |
| Whether a task's steps are up to date | `npm run pipeline:status -- <task-id>` |

Each step changes only its own folder. If a later step finds the RFC, the catalog or the
tests wrong, stop and tell the user instead of fixing an earlier step's folder.
Step 5 is the exception: it may touch tool configuration, scripts and CI anywhere, and fix
violations of new rules in this task's code.

Follow the rules in `.claude/rules/` and `docs/review-rules.md`; they come from past reviews.

The event catalog in `events/` is the source of truth for message contracts; every RFC is
also recorded there as an ADR. Every logic change ships with logs, traces and metrics
(`docs/observability-conventions.md`), and every RFC scenario id has a black-box and an
observability test. `npm run verify` checks that each layer of a task agrees with the
layers above it. Commits made by a pipeline skill carry the trailer
`Pipeline-Step: <step>`; any other commit on a step branch is a human edit, and
`/rules-from-review` learns from those as well as from review comments.

@events/AGENTS.md

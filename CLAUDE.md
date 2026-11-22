# Repository guide

This repository follows a four-step delivery pipeline per task. Each step has a skill in
`.claude/skills/` and its own branch, created from the previous one:

1. `/rfc-create <task-id>` → branch `rfc/<task-id>` → `rfcs/<task-id>.md`
2. `/events-from-rfc <task-id>` → branch `event/<task-id>` → EventCatalog in `events/`
3. `/tests-from-events <task-id>` → branch `test/<task-id>` → integration tests in `tests/`
4. `/feature-from-tests <task-id>` → branch `feature/<task-id>` → code in `source/`

Each step changes only its own folder. If a later step finds the RFC, the catalog or the
tests wrong, stop and tell the user instead of fixing an earlier step's folder.

The event catalog in `events/` is the source of truth for message contracts.

@events/AGENTS.md

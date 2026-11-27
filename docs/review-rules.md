# Repository rules from code review

The single list of rules learned from reviews. Filled in by `/rules-from-review <task-id>`
(step 5 of the pipeline, branch `check/<task-id>`).

- **automated** rules are enforced by a tool; run all of them with the aggregate `check`
  command.
- **agent** rules live in `.claude/rules/<area>.md` and are loaded by Claude Code on every task.

| Id | Rule | Class | Enforcement | Where | Added in |
|----|------|-------|-------------|-------|----------|

## Not generalised remarks

Remarks that applied only to one task's logic, kept for reference.

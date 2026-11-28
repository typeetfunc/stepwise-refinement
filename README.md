# Code Quality Playground

Once per repository: `/pipeline-init` — clarifies the stack, installs tools for every kind of
testing and checks, adapts the skills and creates `.pipeline/initialized` (guards against re-running).

Each task goes through a chain of branches; every step has its own Claude Code skill
(`.claude/skills/`), the argument is the task id:

| Step | Skill | Branch (from) | What changes |
|------|-------|---------------|--------------|
| 1 | `/rfc-create <task-id> [description]` | `rfc/<task-id>` (from `main`) | `rfcs/<task-id>.md` (BDD use cases with ids, invariants, observability) |
| 2 | `/events-from-rfc <task-id>` | `event/<task-id>` (from `rfc/<task-id>`) | EventCatalog in `events/` + RFC as an ADR in `events/adrs/` |
| 3 | `/tests-from-events <task-id>` | `test/<task-id>` (from `event/<task-id>`) | tests in `tests/`: black-box + observability for every case, property / model-based |
| 4 | `/feature-from-tests <task-id>` | `feature/<task-id>` (from `test/<task-id>`) | code in `source/` with mandatory logs, traces, metrics; mutation testing |
| 5 | `/rules-from-review <task-id> [PR…]` | `check/<task-id>` (from `feature/<task-id>`) | rules from review: automated checks (linters, Semgrep, CodeQL, dependency-cruiser, fitness…) or agent rules in `.claude/rules/`; registry — `docs/review-rules.md` |

```
rfcs/      per-task RFCs + template
events/    EventCatalog (domains, services, messages, schemas, fitness rules)
tests/     integration tests
source/    service code
docs/      review rules registry, observability conventions, theoretical background
.pipeline/ stack and tools (config.yml), init guard
.claude/skills/
  rfc-create, events-from-rfc, tests-from-events, feature-from-tests,
  rules-from-review, pipeline-init                                     — pipeline
  catalog-documentation-creator, fitness-functions                     — official EventCatalog skills
```

The official skills are taken from [event-catalog/skills](https://github.com/event-catalog/skills)
(MIT, commit `3968cc9`). To update: `npx skills add event-catalog/skills --skill catalog-documentation-creator`.

How to run the catalog — see [`events/README.md`](events/README.md).

Theoretical background (stepwise refinement, Event-B, contract-based design, SDD): [`docs/refinement-background.md`](docs/refinement-background.md).

Branch review happens in a local Forgejo (MRs are opened automatically on push, `/rules-from-review` pulls comments from them and replies): [`docs/forgejo.md`](docs/forgejo.md).

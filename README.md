# Stepwise Refinement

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
scripts/   traceability, cross-layer verify, pipeline status, human edits, Forgejo adapter
.pipeline/ stack and tools (config.yml), init guard
.claude/skills/
  rfc-create, events-from-rfc, tests-from-events, feature-from-tests,
  rules-from-review, pipeline-init                                     — pipeline
  catalog-documentation-creator, fitness-functions                     — official EventCatalog skills
```

The official skills are taken from [event-catalog/skills](https://github.com/event-catalog/skills)
(MIT, commit `3968cc9`). To update: `npx skills add event-catalog/skills --skill catalog-documentation-creator`.

How to run the catalog — see [`events/README.md`](events/README.md).

Every step's `SKILL.md` is a stage contract: an *Inputs* table (which reference and working
files to load, and which sections) and a *Verify* section (how the output is checked
against the layers above it). Three scripts support the chain:

| Command | What it does |
|---------|--------------|
| `npm run verify -- <task-id> [--stage <step>]` | Cross-layer check: ADR and catalog match the RFC, tests cover every id, code references every new message, sub-task contracts name real parent ids. Part of `npm run check`. |
| `npm run pipeline:status -- <task-id>` | Which step branches have not merged the step before them, which RFC ids the ADR or tests still lack, and agent vs human commits per step. |
| `npm run human-edits -- <task-id>` | Human commits on step branches in the review-comment format, so `/rules-from-review` learns from edits as well as comments. |

A component's part of a task can become a sub-task `<task-id>-<component>` with its own
run of the pipeline; `source/<component>/CONTEXT.md` holds that component's contract.

Theoretical background (stepwise refinement, Event-B, contract-based design, SDD, ICM): [`docs/refinement-background.md`](docs/refinement-background.md).

Branch review happens in a local Forgejo (MRs are opened automatically on push, `/rules-from-review` pulls comments from them and replies): [`docs/forgejo.md`](docs/forgejo.md).

## Example run: EX-1, installment plan checkout

`main` holds only the pipeline itself. A full run of it for one example task, **EX-1**
(a merchant's checkout splits an order into a 3, 4 or 6 installment plan; Node 24,
TypeScript, Temporal and Kafka), lives on stacked branches, each created from the previous
one and reviewed as its own merge request in the local Forgejo:

| Branch | Step | What it contains |
|--------|------|------------------|
| `chore/pipeline-init` | `/pipeline-init` (merged into `main`, MR !4) | Stack and tools in `.pipeline/config.yml`: Node 24, Temporal, Kafka (Redpanda), Vitest, Stryker, dependency-cruiser, EventCatalog |
| `rfc/EX-1` | 1, `/rfc-create` (MR !5) | `rfcs/EX-1.md`: BDD use cases with ids (`UC-EX-1-…`), invariants (the schedule adds up to the order amount, reservations never exceed the limit), observability plan |
| `event/EX-1` | 2, `/events-from-rfc` (MR !6) | EventCatalog in `events/`: Installments domain, InstallmentsService, `InstallmentPlanCreated` / `InstallmentPlanRejected` and the API messages with schemas, the checkout flow, channels, fitness rules, and the RFC as ADR EX-1 |
| `test/EX-1` | 3, `/tests-from-events` (MR !7) | `tests/EX-1/`: a black-box and an observability test for every use case id, property and model-based tests, test infrastructure (Temporal dev server, Redpanda in Testcontainers) |
| `feature/EX-1` | 4, `/feature-from-tests` (MR !8) | `source/installments/`: HTTP API, Temporal workflow and activities, Kafka producer, logs / traces / metrics with OTLP export; pure domain logic with unit and property tests; mutation testing with Stryker |
| `check/EX-1` | 5, `/rules-from-review` (MR !9) | Rules from the review of MRs !7 and !8: [`docs/review-rules.md`](docs/review-rules.md), ESLint rules and `scripts/step-scope.mjs` run by `npm run check`, agent rules in `.claude/rules/`, and the fixes of the reviewed code |

The run went through the pipeline twice. After the first pass a broker outage scenario
(`UC-EX-1-03.1`: the plan survives Kafka being down, and publish failures are counted) was
added to the RFC, and the change flowed down again: `main` was merged into `rfc/EX-1`, each
branch into the next one, and every step updated only its own folder.

The review found 5 bugs (among them a timestamp taken inside a retried activity, a 500 on a
malformed path, an unbounded request body, telemetry lost on shutdown) and 9 remarks in
total. They became 8 rules: 4 are enforced by `npm run check`, 4 are agent rules that Claude
Code loads on every task. The full log of what was found and where each rule is enforced is
in `docs/review-rules.md` on `check/EX-1`.

To look at the result, check out `check/EX-1`, the tip of the stack: it contains every step.
To run the tests, see [`tests/README.md`](tests/README.md) (needs Docker and Node 24).

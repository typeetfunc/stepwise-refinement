# Component context template

`/pipeline-init` writes one `source/<component>/CONTEXT.md` per component from this
template. It is the component's own routing file: the pipeline skills read it instead of
the whole repository when a task, or a sub-task `<task-id>-<component>`, changes this
component. Keep it short (well under a page); link to files instead of copying them.

```markdown
# <component>

<One sentence: what this component does and for whom.>

## Stack

The `components` entry `<component>` in `.pipeline/config.yml`: language, framework,
build and unit-test commands. Anything specific to this component that the entry does not
say (for example "workflows must stay deterministic").

## Contract with the parent

What the system around this component may rely on, and what this component relies on.
Sub-task RFCs (`parent: <task-id>`) copy the relevant lines into their *Parent contract*.

- **Guarantees:** the catalog messages it produces (`sends`, with versions), the APIs it
  serves, the invariants it keeps (`INV-<task-id>-NN` from the RFCs that defined them).
- **Assumes:** the messages it consumes (`receives`), the services and infrastructure it
  calls, limits it expects (timeouts, ordering, delivery semantics).

## Where things are

| What | Where |
|------|-------|
| Catalog service page | `events/domains/<Domain>/services/<Service>/index.mdx` |
| Code | `source/<component>/src/` |
| Tests | `tests/<task-id>/` of the tasks below, unit tests next to the code |
| RFCs that changed it | `rfcs/<task-id>.md`, `rfcs/<task-id>-<component>.md` |

## Local rules

Rules from `docs/review-rules.md` and `.claude/rules/` that matter most here, by id, and
any convention that applies only to this component.
```

## When to split a sub-task

`/rfc-create` proposes a sub-task `<task-id>-<component>` when the component's part of a
task needs its own refinement: its own internal messages, a library API, its own
invariants. The sub-task runs the same pipeline (`rfc/<task-id>-<component>` →
`event/…` → `test/…` → `feature/…`) with this file and the parent RFC as inputs, and its
RFC states which parent ids it guarantees. `npm run verify` checks that those ids exist in
the parent RFC.

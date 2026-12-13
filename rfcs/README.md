# RFCs

One RFC per task: `rfcs/<task-id>.md`, written from [`TEMPLATE.md`](TEMPLATE.md).

Create or refine one with `/rfc-create <task-id> [task description]`. The RFC is committed
on branch `rfc/<task-id>` and is the input for the rest of the pipeline, so keep the
sections *Event catalog changes*, *Integration test plan* and *Implementation plan* precise.

Use cases are written as BDD scenarios with stable ids (`UC-<task-id>-NN.M`), invariants as
`INV-<task-id>-NN`. Tests reference these ids: every scenario gets a black-box and an
observability test. `/events-from-rfc` also records each RFC as an ADR in the catalog
(`events/adrs/<task-id>/`).

When one component's part of a task needs its own refinement, it becomes a sub-task
`<task-id>-<component>` with its own RFC, `parent: <task-id>` in the frontmatter and a
*Parent contract* section, and runs the same pipeline on its own branches.

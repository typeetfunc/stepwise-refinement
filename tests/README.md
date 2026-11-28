# Integration tests

Integration tests that check the services in `source/` against the contracts in the
event catalog (`events/`).

No test stack is set up yet. Run `/pipeline-init` once to choose and install it; it
documents here:

- the stack and test runner;
- how services and the message broker are started;
- the command that runs the tests.

For every RFC scenario `UC-<task-id>-NN.M` there are two tests: black-box `[bb]` (result)
and white-box `[obs]` (logs, traces, metrics, see `docs/observability-conventions.md`).
Invariants `INV-<task-id>-NN` are covered by property-based or model-based tests.

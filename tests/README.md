# Integration tests

Integration tests that check the services in `source/` against the contracts in the
event catalog (`events/`).

No test stack is set up yet. The first run of `/tests-from-events <task-id>` proposes one
that fits `source/` and documents here:

- the stack and test runner;
- how services and the message broker are started;
- the command that runs the tests.

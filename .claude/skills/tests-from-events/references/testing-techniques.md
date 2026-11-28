# Testing techniques

How to derive and write each kind of test in this pipeline. Tool names are examples per
stack; `/pipeline-init` records the chosen ones in `.pipeline/config.yml`.

## 1. Black-box scenario tests (from BDD use cases)

**Source:** RFC *Use cases (BDD)*, scenario ids `UC-<task-id>-NN.M`.

- One test per scenario. Given = fixtures / preconditions, When = one action through the
  public interface, Then = assertions on observable results only.
- Start real dependencies the way production does (broker, database) with Testcontainers
  or docker compose; do not mock what the scenario is about.
- Assert published messages by catalog channel address, message name and version, and
  validate payloads against the catalog JSON Schema.
- Use the concrete example values from the scenario. Add a table / examples outline when
  the RFC lists several examples.

| Stack | Runner | Gherkin (optional) | Infrastructure |
|-------|--------|--------------------|----------------|
| TS/JS | Vitest, Jest | Cucumber.js, jest-cucumber | Testcontainers for Node |
| Python | pytest | pytest-bdd, behave | testcontainers-python |
| JVM | JUnit 5 | Cucumber-JVM | Testcontainers |
| Go | go test | godog | testcontainers-go |
| .NET | xUnit / NUnit | Reqnroll (SpecFlow successor) | Testcontainers for .NET |

## 2. White-box observability tests

**Source:** RFC *Observability* table and `docs/observability-conventions.md`.

For each scenario run the same setup with telemetry captured and assert on it.

**Capturing telemetry**

- In-process: OpenTelemetry SDK with in-memory exporters (`InMemorySpanExporter`,
  `InMemoryMetricReader` / in-memory metric exporter, an in-memory or captured log
  processor). Reset between tests.
- Out-of-process (services in containers): run an OpenTelemetry Collector in the test
  environment with a file or in-memory exporter (or Jaeger / Tempo + Prometheus) and query
  it from the test. Wait for export (force flush) before asserting.

**What to assert**

- **Traces:** span names exactly as in the conventions; span kind (producer, consumer,
  server, internal); one trace across the whole flow (context propagated through message
  headers); parent/child or links; required attributes (`messaging.system`,
  `messaging.destination.name`, message name and version, business keys); error status
  and recorded exception on failure scenarios.
- **Metrics:** the delta, not the absolute value (read before and after the scenario);
  correct labels (`service`, `message`, `version`, `flow`, `step`, `outcome`); histogram
  has a new sample for duration metrics; no high-cardinality labels.
- **Logs:** the required event names at the required level; fields `trace_id`, `span_id`,
  `service` and the business keys; no personal data or secrets; no ERROR logs in happy
  paths.
- **Flow changes:** if the RFC changes a catalog flow, assert the new `flow` / `step`
  labels and spans exist and the removed ones are no longer emitted.

## 3. Property-based testing

**Source:** RFC invariants `INV-<task-id>-NN`, JSON Schema constraints, catalog relations.

**Finding properties** (common patterns):

- *Invariant*: something always holds (`reserved ≤ limit`, sum of installments = total).
- *Round trip*: serialise → deserialise gives the original (message ↔ schema).
- *Idempotency*: handling the same message twice equals handling it once.
- *Commutativity / order independence*: where the RFC says order does not matter.
- *Oracle / reference model*: compare with a simple, obviously correct implementation.
- *Metamorphic*: changing the input in a known way changes the output in a known way
  (doubling the amount doubles every installment).
- *Validity*: every generated valid input is accepted and every output matches the schema;
  every invalid input is rejected with the documented error.

**Writing them**

- Build generators from the schema (types, ranges, enums, required fields), then narrow to
  domain-valid values. Keep generators composable and shrinkable.
- Make failures reproducible: print the seed, allow replay.
- Keep runs bounded in CI (number of examples, time budget); run longer locally / nightly.

| Stack | Library |
|-------|---------|
| TS/JS | fast-check |
| Python | Hypothesis (also `hypothesis-jsonschema` for schema-based generators) |
| JVM | jqwik, junit-quickcheck; Kotest property testing |
| Go | rapid, gopter, `testing/quick` |
| .NET | FsCheck, CsCheck |
| Rust | proptest, quickcheck |

## 4. Model-based (stateful) testing

**Source:** RFC state diagram and transitions table, EventCatalog flows (steps = states,
messages = transitions), invariants.

- Write a **model**: the simplest in-memory representation of the expected state
  (for example a map of plans and a remaining limit).
- Define **commands** (create plan, reserve limit, deliver event again, deliver out of
  order, fail a dependency), each with a precondition and the expected effect on the model.
- The framework generates random command sequences, runs them against the real system and
  the model, and after each step checks that they agree and that all invariants hold.
- Use it for lifecycles, retries, duplicate delivery, out-of-order events and compensations.
  These are where scenario tests usually miss bugs.
- Alternative for larger flows: generate test paths from a graph model (all transitions,
  all states coverage).

| Stack | Tool |
|-------|------|
| TS/JS | fast-check model-based testing (`fc.commands`, `fc.modelRun` / `asyncModelRun`) |
| Python | Hypothesis stateful testing (`RuleBasedStateMachine`) |
| JVM | jqwik stateful testing (`ActionChain`), GraphWalker (graph models) |
| Go | rapid state machine testing (`rapid.StateMachine`-style actions) |
| .NET | FsCheck model-based testing, CsCheck |
| Any | GraphWalker, AltWalker (graph / path generation) |

## 5. Mutation testing

**Purpose:** measure whether the tests would notice a bug. The tool changes the code
(flips conditions, changes boundaries, removes calls) and checks that some test fails.

- Runs in step 4 (`/feature-from-tests`) on the changed code, because the code does not
  exist yet in step 3. In step 3, write tests that will kill mutants:
  - assert exact values and boundaries (`<` vs `<=`), not only "no error";
  - cover both sides of every guard from the RFC;
  - assert that failures are reported (error returned, event published, metric with
    `outcome="error"`), not only that no exception escaped;
  - assert that side effects happen (message published, metric incremented); removed
    calls are a common surviving mutant, and white-box tests are good at killing them.
- Scope runs to changed files (incremental mode) to keep them fast.
- Threshold: the mutation score for changed code is recorded in `.pipeline/config.yml`;
  surviving mutants are reported to the user, not hidden.

| Stack | Tool |
|-------|------|
| TS/JS | StrykerJS |
| Python | mutmut, cosmic-ray |
| JVM | PIT (pitest) |
| Go | gremlins, go-mutesting |
| .NET | Stryker.NET |
| Rust | cargo-mutants |

## 6. Contract tests (where services talk directly)

- Validate every produced and consumed message against the catalog schema.
- For request/response APIs between services, consider consumer-driven contracts (Pact).

# Tool matrix for /pipeline-init

Defaults to propose per stack. Prefer what the repository already uses. Versions are
pinned at install time.

## Testing

| Need | TS / JS (Node) | Python | JVM (Java / Kotlin) | Go | .NET |
|------|----------------|--------|---------------------|----|------|
| Scenario runner | Vitest (or Jest) | pytest | JUnit 5 (Kotest for Kotlin) | go test + testify | xUnit |
| Gherkin (optional) | Cucumber.js / jest-cucumber | pytest-bdd | Cucumber-JVM | godog | Reqnroll |
| Infrastructure | Testcontainers for Node | testcontainers-python | Testcontainers | testcontainers-go | Testcontainers for .NET |
| Schema validation | ajv | jsonschema | networknt json-schema-validator | santhosh-tekuri/jsonschema | JsonSchema.Net |
| Property-based | fast-check | Hypothesis (+ hypothesis-jsonschema) | jqwik / Kotest property | rapid | FsCheck / CsCheck |
| Model-based | fast-check `commands` | Hypothesis `RuleBasedStateMachine` | jqwik stateful, GraphWalker | rapid state machine | FsCheck model-based |
| Mutation | StrykerJS | mutmut (or cosmic-ray) | PIT | gremlins | Stryker.NET |
| Contract (HTTP) | Pact JS | Pact Python | Pact JVM | Pact Go | PactNet |

## Observability in tests

| Need | TS / JS | Python | JVM | Go | .NET |
|------|---------|--------|-----|----|------|
| SDK | `@opentelemetry/sdk-node` | `opentelemetry-sdk` | OpenTelemetry Java SDK / agent | `go.opentelemetry.io/otel/sdk` | `OpenTelemetry` .NET |
| In-memory spans | `InMemorySpanExporter` | `InMemorySpanExporter` | `InMemorySpanExporter` (sdk-testing) | `tracetest.SpanRecorder` | `InMemoryExporter` |
| In-memory metrics | `InMemoryMetricExporter` + `PeriodicExportingMetricReader` | `InMemoryMetricReader` | `InMemoryMetricReader` | `metric.NewManualReader` | `InMemoryExporter` for metrics |
| Logs capture | pino / winston test transport, OTel logs in-memory exporter | `caplog`, OTel logs in-memory exporter | Logback `ListAppender`, OTel in-memory log exporter | `slog` handler to buffer | `InMemoryExporter` for logs |
| Out-of-process | OpenTelemetry Collector container with file exporter, or Jaeger + Prometheus containers; query after force flush | same | same | same | same |

## Quality checks (for review rules)

See `.claude/skills/rules-from-review/references/check-classes.md` for the full list by
class. Typical minimal start:

| Stack | Format | Lint | Architecture | Security | Dependencies |
|-------|--------|------|--------------|----------|--------------|
| TS / JS | Prettier | ESLint + typescript-eslint | dependency-cruiser | Semgrep, gitleaks | knip |
| Python | Ruff format | Ruff | import-linter | Semgrep / Bandit, gitleaks | deptry |
| JVM | Spotless | Detekt / Checkstyle | ArchUnit | Semgrep / SpotBugs, gitleaks | OWASP dependency-check |
| Go | gofumpt | golangci-lint | go-arch-lint / depguard | gosec, gitleaks | govulncheck |
| .NET | dotnet format | Roslyn analyzers | NetArchTest | Semgrep, gitleaks | dotnet list package --vulnerable |

Cross-stack: CodeQL (if the host supports code scanning), code-maat for history analysis,
EventCatalog linter and fitness functions for the catalog.

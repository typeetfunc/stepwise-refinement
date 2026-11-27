# Classes of automated checks

Use this file to decide whether a review rule can be enforced by a tool, and which tool
fits the repository's stack. The tool lists are examples, not a closed set: pick what the
repository already uses first.

## When is a rule automatable?

A rule is automatable when **all** of these hold:

1. **Objective** — two reviewers would agree whether code breaks it.
2. **Decidable from artefacts** — the answer is in the code, schemas, catalog, config,
   build output or git history, not in someone's head or in runtime behaviour you cannot
   reproduce in CI.
3. **Acceptable precision** — the check will not flood the team with false positives.
   A noisy check gets disabled; prefer a narrow rule that is always right.
4. **Cheap enough** — it can run on every commit or PR.

If only some cases can be detected, the rule is `partly` automatable: automate those and
write an agent rule for the rest.

Typical **not** automatable rules: naming that depends on domain meaning, "choose the
simpler design", "explain why in the RFC", "do not over-abstract", trade-offs that depend
on business context. These become agent rules.

## Classes

### 1. Formatting and style

Whitespace, ordering, quotes, import order, file layout.

| Stack | Tools |
|-------|-------|
| JS/TS | Prettier, ESLint stylistic rules, Biome |
| Python | Ruff format, Black, isort |
| Go | gofmt, goimports, gofumpt |
| JVM | Spotless, ktlint, google-java-format |
| .NET | dotnet format, EditorConfig |
| Any | EditorConfig, markdownlint, yamllint |

### 2. Code-level lint rules

Banned APIs, patterns, complexity limits, error handling patterns, naming by regex,
forbidden constructs.

| Stack | Tools |
|-------|-------|
| JS/TS | ESLint (`no-restricted-imports`, `no-restricted-syntax`, custom rules), Biome, typescript-eslint |
| Python | Ruff, Pylint, flake8 plugins |
| Go | golangci-lint (revive, errcheck, forbidigo) |
| JVM | Detekt, Checkstyle, PMD, Error Prone, SpotBugs |
| .NET | Roslyn analyzers, StyleCop |
| Any | **Semgrep** custom patterns (fast way to encode "never write X like this") |

Example: "Do not call `console.log` in services" → ESLint `no-console` scoped to `source/**`.

### 3. Types and nullability

Strictness, no `any`, exhaustive handling, nullable discipline.

| Stack | Tools |
|-------|-------|
| TS | `tsc --noEmit` with `strict`, `noUncheckedIndexedAccess`; typescript-eslint `no-explicit-any` |
| Python | mypy, pyright (strict mode) |
| JVM | NullAway, Kotlin compiler flags |

### 4. Contracts and schemas (APIs, events, messages)

Schema validity, naming conventions in schemas, required fields, backwards compatibility,
versioning.

| Kind | Tools |
|------|-------|
| EventCatalog | `eventcatalog-linter` (`npm run lint`), **fitness functions** (`npm run fitness`, see the `fitness-functions` skill) |
| JSON Schema | ajv-cli, json-schema-diff tools for breaking changes |
| OpenAPI | Spectral, Redocly CLI, oasdiff (breaking changes) |
| AsyncAPI | `asyncapi validate`, Spectral AsyncAPI ruleset |
| Protobuf | buf lint, buf breaking |
| Consumer-driven | Pact (contract tests) |

Example: "Every event payload has `occurredAt`" → fitness function over all event schemas.

### 5. Architecture and dependency rules

Layering, module boundaries, forbidden dependencies between services or packages, cycles,
"domain does not import infrastructure", "service A never calls service B directly".

| Stack | Tools |
|-------|-------|
| JS/TS | **dependency-cruiser**, eslint-plugin-boundaries, Nx `enforce-module-boundaries`, madge (cycles) |
| Python | import-linter, pydeps |
| Go | go-arch-lint, depguard (golangci-lint) |
| JVM | ArchUnit, jQAssistant |
| .NET | NetArchTest, ArchUnitNET |
| Catalog level | EventCatalog fitness functions (domain boundaries, who may consume what) |
| Cross-repo / large code bases | **Glean** (Meta's code-fact indexer; write Angle queries over the indexed code, run them in CI and fail on results), Sourcegraph code search / batch checks |

Example: "Limits service must not import Installments internals" → dependency-cruiser
`forbidden` rule on `source/limits/** → source/installments/(?!api)`.

### 6. Security and semantic / data-flow analysis

Injection, unsafe deserialisation, secrets, taint from input to sink, auth checks present.

| Kind | Tools |
|------|-------|
| Data-flow / semantic queries | **CodeQL** (custom QL queries, GitHub code scanning), Semgrep (taint mode) |
| Language specific | Bandit (Python), gosec (Go), SpotBugs + FindSecBugs (JVM), eslint-plugin-security |
| Secrets | gitleaks, trufflehog |
| Containers / IaC | Trivy, Checkov, hadolint (Dockerfiles) |

Example: "Amounts from the request must be validated before reaching the limits service"
→ CodeQL or Semgrep taint rule from HTTP handler params to the limits client.

### 7. Third-party dependencies and supply chain

Unused or missing dependencies, banned packages, licences, vulnerabilities, version pinning.

| Kind | Tools |
|------|-------|
| Unused / missing | knip, depcheck (JS/TS); deptry (Python) |
| Vulnerabilities | npm audit, osv-scanner, Snyk, Dependabot / Renovate |
| Licences | license-checker, licensee, FOSSA |
| Banned / pinned | dependency-cruiser `forbidden` on `node_modules`, Renovate rules, syncpack |

### 8. Code health and change history

Hotspots, change coupling ("these two files always change together, so the boundary is
wrong"), knowledge concentration, growing complexity.

| Kind | Tools |
|------|-------|
| Git history analysis | **code-maat** (coupling, churn, authorship), CodeScene, git-of-theseus |
| Complexity / size | ESLint `complexity`, `max-lines`; radon / xenon (Python); gocyclo; lizard (many languages); SonarQube |
| Duplication | jscpd, PMD CPD, Sonar |

These checks are usually thresholds or trend reports rather than hard failures. Use them
for rules like "do not keep growing this module" or "changes to X should not require
changes to Y", and report instead of failing the build when the signal is noisy.

### 9. Tests

Coverage thresholds, mutation score, test naming, forbidden `.only`/`.skip`, tests next to
code, every RFC scenario has a test.

| Kind | Tools |
|------|-------|
| Coverage | c8 / istanbul / vitest / jest `coverageThreshold`, pytest-cov `--cov-fail-under`, JaCoCo |
| Mutation | Stryker, mutmut, PIT |
| Lint for tests | eslint-plugin-jest / vitest (`no-focused-tests`, `no-disabled-tests`) |
| Traceability | a small script or fitness function that checks every RFC scenario id appears in `tests/` |

### 10. Docs, commits and process

Commit message format, PR description, changelog, "changes in `events/` need an RFC",
"schema change needs a version bump", CODEOWNERS.

| Kind | Tools |
|------|-------|
| Commits | commitlint, conventional commits |
| PR rules | **Danger** (danger-js / danger-kotlin), GitHub Actions scripts |
| Prose | Vale, markdownlint, cspell |
| Ownership | CODEOWNERS, EventCatalog `owners` + fitness function |

Example: "An event schema change must bump the event version" → Danger rule or fitness
function comparing the schema in the PR with `main`.

## Wiring checklist

For every automated rule:

- [ ] tool installed with a pinned version, in the right package
- [ ] rule configured, with a comment referencing the rule id
- [ ] script added (`npm run check:<name>`) and included in the aggregate `check`
- [ ] runs in pre-commit and/or CI
- [ ] proven to fail on the original bad example from the review
- [ ] existing violations fixed, baselined or scoped, as agreed with the user
- [ ] listed in `docs/review-rules.md`

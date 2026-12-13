---
name: pipeline-init
description: One-time setup of the delivery pipeline for this repository. Asks the user about the stack (per component - orchestrator, services, libraries), picks and installs the tools for every kind of testing (scenario, observability, property-based, model-based, mutation, contract) and for review-rule checks, tailors the pipeline skills to the stack, and writes the .pipeline/initialized guard so it cannot be run again by accident. Use only when the user runs /pipeline-init.
argument-hint: "[--force]"
allowed-tools: Read, Write, Edit, Glob, Grep, Skill, Bash(git status:*), Bash(git branch:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git remote:*), Bash(ls:*), Bash(cat:*), Bash(npm:*), Bash(npx:*), Bash(node --version), Bash(python3 --version), Bash(go version), Bash(java -version), Bash(dotnet --version), Bash(docker --version)
disable-model-invocation: true
---

# Initialise the delivery pipeline

This skill runs **once per repository**. It turns the generic pipeline
(**rfc → event → test → feature → check**) into one that fits this repository's stack:
it chooses the tools, installs them, scaffolds the test harness and telemetry capture,
and writes the choices where the other skills read them.

## Step 0. Guard against re-running

1. If `.pipeline/initialized` exists, **stop**. Show its content (date, who, stack summary)
   and tell the user the repository is already initialised. To change the stack later,
   edit `.pipeline/config.yml` and the "Stack specifics" sections by hand, or ask for a
   targeted change.
2. Only if the user passed `--force` in `$ARGUMENTS` **and** confirms in this
   conversation that they want to re-initialise, continue; treat it as an update, never
   delete existing tests or rules.
3. Run `git status`. If there are uncommitted changes, ask how to proceed.
4. Create the branch `chore/pipeline-init` from `main`.

## Step 1. Discover what exists

Without asking yet, inspect the repository and report what you found:

- languages and build files (`package.json`, `pyproject.toml`, `go.mod`, `pom.xml`,
  `build.gradle*`, `*.csproj`, `Cargo.toml`) in `source/`, `tests/` and the root;
- existing linters, formatters, test runners, CI (`.github/workflows/`, `.forgejo/workflows/`,
  `.gitlab-ci.yml`), pre-commit hooks, Docker / compose files;
- the event catalog: domains, services, channels and their protocols (for example Kafka);
- the git remote (GitHub, Forgejo / Gitea, GitLab, none).

## Step 2. Ask the user about the stack

Ask in small batches and propose defaults based on Step 1:

1. **Components.** List the deployable components and libraries (for example an
   orchestrator, the services from the catalog, shared libraries). For each: language and
   version, framework, how it is built and run. Components may differ.
2. **Infrastructure for tests.** Broker (from the catalog channels), databases,
   Testcontainers or docker compose, local vs CI.
3. **Observability.** OpenTelemetry SDK (default), log library, metrics backend and trace
   backend used in production (for dashboards), how telemetry is captured in tests
   (in-memory exporters for in-process tests, an OTel Collector container for
   out-of-process tests).
4. **Testing tools.** Show a proposal per component from
   [references/tool-matrix.md](references/tool-matrix.md): scenario runner (and Gherkin
   runner if wanted), property-based library, model-based tool, mutation tool and score
   threshold for changed code (default 80 %), contract / schema validation.
5. **Quality checks for review rules.** Formatter, linter, architecture / dependency
   checker, security scanner, history analysis (see the `rules-from-review` skill's
   `references/check-classes.md`). Start small: only tools the team will actually run.
6. **Review host.** Where reviews happen (GitHub, Forgejo, GitLab, files) and, for a
   self-hosted host, its URL, repository and the name of the environment variable with the
   token (never the token itself).
7. **CI.** Which CI runs the checks, if any.

Summarise all choices in one table and get the user's confirmation. List every
dependency you are going to install.

## Step 3. Install and scaffold

For each component, with pinned versions:

1. Install the chosen dev dependencies in the right package.
2. Scaffold the test harness in `tests/`:
   - starting the system and its infrastructure (Testcontainers / compose);
   - helpers to load JSON Schemas from `events/` and validate messages;
   - telemetry capture (in-memory exporters or a test Collector) and assertion helpers for
     spans, metric deltas and log events;
   - one tiny example of each test kind (black-box, observability, property-based,
     model-based) against the existing catalog, so the setup is proven to work;
   - a traceability check that every `UC-*` scenario id in `rfcs/` has a `[bb]` and an
     `[obs]` test, and every `INV-*` id has a property or model-based test
     (`scripts/traceability.mjs`, reused by the cross-layer check `scripts/verify-layers.mjs`).
3. Configure mutation testing (incremental / changed files) with the agreed threshold.
4. Add the quality tools from Step 2.5 with a minimal config.
5. Add scripts: `test`, `test:bb`, `test:obs`, `test:property`, `test:model`, `mutation`,
   `traceability`, `verify` (`scripts/verify-layers.mjs`), `pipeline:status`
   (`scripts/pipeline-status.mjs`), `human-edits` (`scripts/human-edits.mjs`), and an
   aggregate `check` (lint, format check, architecture, catalog `lint` + `fitness`,
   `verify`). Add them to pre-commit and CI if those exist. The three pipeline scripts are
   stack-neutral (Node only); keep them even when the components use another language.
6. Run every script once and fix the setup until it works.

## Step 4. Write the configuration

Create `.pipeline/config.yml` — the single place the other skills read the stack from:

```yaml
version: 1
components:
  - name: <component>
    path: source/<component>
    language: <language + version>
    framework: <framework>
    build: <command>
    unitTest: <command>
tests:
  path: tests
  runner: <tool>
  gherkin: <tool or none>
  property: <tool>
  model: <tool>
  mutation:
    tool: <tool>
    command: <command>
    threshold: 80
  commands:
    all: <command>
    blackBox: <command>
    observability: <command>
    traceability: <command>
    verify: npm run verify -- <task-id> --stage <step>
    status: npm run pipeline:status -- <task-id>
    humanEdits: npm run human-edits -- <task-id> --out .pipeline/review/<task-id>.human-edits.json
observability:
  sdk: opentelemetry
  capture: <in-memory | collector>
  backends: { metrics: <...>, traces: <...>, logs: <...> }
checks:
  aggregate: <command>
  tools: [<tool>, ...]
review:
  provider: <github | forgejo | gitlab | file>
  url: <base url, for self-hosted>
  repo: <owner/name>
  tokenEnv: <ENV_VAR_NAME>
  command: <optional adapter command that prints normalised review comments>
ci: <none | github-actions | forgejo-actions | gitlab-ci>
```

Add `.pipeline/review/` to `.gitignore`.

## Step 5. Tailor the skills and docs

Update these files so they name the concrete tools and commands. Add or replace a section
`## Stack specifics (generated by /pipeline-init)` at the end of each; do not rewrite the
generic instructions:

- `.claude/skills/tests-from-events/SKILL.md` — runner, file layout, how to write a
  black-box, observability, property-based and model-based test in this stack (short code
  skeletons), how to run each.
- `.claude/skills/feature-from-tests/SKILL.md` — build, unit test, instrumentation API
  (how to create spans, metrics, logs in this stack), mutation command and threshold.
- `.claude/skills/rules-from-review/SKILL.md` — which check tools are installed and where
  their configs are, and the review provider.
- `tests/README.md`, `source/README.md` — how to build, run and test.
- `docs/observability-conventions.md` — the "Stack specifics" section: SDK packages,
  exporters, capture in tests, backends.

Then write `source/<component>/CONTEXT.md` for every component from
[references/component-context.md](references/component-context.md): the component's own
routing file, read by the pipeline skills when a task or a sub-task changes it. Fill in
what Step 2 established; leave the contract lines the catalog does not define yet as
`TODO` for the first RFC that touches the component.

## Step 6. Write the guard and commit

1. Create `.pipeline/initialized`:

   ```
   initialized: <YYYY-MM-DD>
   by: <git user.name>
   stack: <one-line summary>
   note: Created by /pipeline-init. While this file exists, /pipeline-init refuses to run.
         Change the stack by editing .pipeline/config.yml, or run /pipeline-init --force.
   ```

2. `git add` everything you created or changed and commit with the message
   `chore: initialise delivery pipeline for <stack summary>`.
3. Do not push unless the user asks. Tell the user to merge `chore/pipeline-init` into
   `main`: the guard takes effect for everyone once it is on `main`.

## Finish

Tell the user the chosen stack and tools per component, the scripts and how to run them,
what each example test proved, what was added to CI / pre-commit, and that the pipeline
starts with `/rfc-create <task-id>`.

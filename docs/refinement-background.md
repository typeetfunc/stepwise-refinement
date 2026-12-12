# Theoretical background of the pipeline: stepwise refinement and hierarchical contracts

The repository pipeline (`rfc → event → test → feature`, see [README](../README.md)) is a
multi-layer scheme: at every step the specification becomes more formal, and in the end it
turns into an implementation. When the code itself is multi-level (orchestrator → microservices → libraries),
the underlying components can go through the same path — the scheme becomes fractal.

Typical spec-driven development with LLM agents describes 2–3 layers (spec → code). The ideas
of multi-layer and recursive refinement have long been developed in formal methods and systems
engineering. Below are the main sources.

## 1. The classics: a spec is refined layer by layer down to code

- **Stepwise refinement, N. Wirth, 1971.** This is where it all began: a program is derived from
  an abstract description through a series of refinements.
  [Original](https://john.cs.olemiss.edu/~hcc/csci658/notes/localcopy/WirthStepwiseRefinement.pdf),
  [Adrian Colyer's write-up](https://blog.acolyer.org/2016/10/14/program-development-by-stepwise-refinement/).
- **Event-B / B-method (J.-R. Abrial).** Closest to our scheme: a chain of models
  M0 → M1 → … → Mn, each refining the previous one and formally proven against it;
  the last one is translated into code. There is decomposition: a model at some level is split into
  subsystems, and each is then refined on its own — this is exactly the fractality.
  [Decomposition Structures for Event-B](https://www.academia.edu/178226733/Decomposition_Structures_for_Event_B),
  [Refinement of Decomposed Models by Interface Instantiation](https://www.southampton.ac.uk/~tsh2n14/publications/journals/intfref-scp2014.pdf),
  [event-b.org](https://www.event-b.org/) (the Rodin tool, tutorials).
- **Model-Driven Architecture (OMG).** Layers CIM → PIM → PSM → code; the model on each layer is
  more technical than the last. [Overview](https://en.wikipedia.org/wiki/Model-driven_architecture),
  [OMG specs](https://www.omg.org/mda/specs.htm).

### Event-B in more detail

- **Context** — the static part: sets, constants, axioms.
- **Machine** — variables, **invariants** (what is always true) and **events**
  `when guard then action`.
- **Refinement:** new variables appear on the lower layer, linked to the upper one by a
  **gluing invariant**. A concrete event refines an abstract one:
  the guard can only be strengthened, and the effect is consistent with the abstract one. New events refine `skip`
  (they change nothing for the upper level) and must not loop forever (*variant*).
- **Proof obligations** are generated automatically and discharged by provers or manually.
- **Decomposition:** via shared variables (Abrial) or via shared events (Butler); each
  sub-machine is then refined independently.
- Well-known application: Paris Métro Line 14 (Météor, 1998), later train control
  systems (CBTC) at Alstom, Siemens and others.

An example from our domain:

```
M0 (abstraction, ≈ RFC)
  variables: reserved, limit
  invariant: reserved ≤ limit
  event CreatePlan(amount):
    when reserved + amount ≤ limit
    then reserved := reserved + amount

M1 (refinement, ≈ EventCatalog)
  variables: pendingReservations, plans
  gluing invariant: reserved = sum(plans.amount)
  event ReserveLimit refines skip        // new internal event
  event CreatePlan refines CreatePlan    // now in two steps, via LimitReserved
```

## 2. Fractality: contracts at every level of the hierarchy

- **Contract-based design (Benveniste, Sangiovanni-Vincentelli et al.).** Every component
  has an assume/guarantee contract. The system contract is decomposed into subcomponent contracts,
  and one checks that their composition refines the parent. Then recursively — essentially a theory
  for "orchestrator → microservices → libraries".
  [Multiple Viewpoint Contract-Based Specification and Design](https://www.arxiv.org/pdf/0706.1456),
  [Berkeley EE249 lectures](https://chess.eecs.berkeley.edu:443/design/2012/lectures/EE249_17_Contracts.pdf),
  [Correct-by-construction requirement decomposition](https://arxiv.org/pdf/1909.02070),
  [Modular Assurance with Contract-Based Design](https://arxiv.org/pdf/2402.12804).
- **Systems engineering:** requirements flow-down / allocation and the V-model. Top-level
  requirements are allocated to subsystems; each subsystem has its own left branch of the V
  (requirements → design) and right branch (integration → tests).

## 3. Spec-driven development with LLM agents

- [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
  (martinfowler.com) — three levels:
  - **spec-first** — the spec is written before the code for a task, then loses its relevance;
  - **spec-anchored** — the spec lives on after the task and evolves together with the feature;
  - **spec-as-source** — a human edits only the spec, the code is fully generated.
- [Thoughtworks Tech Radar: Spec-driven development](https://www.thoughtworks.com/radar/techniques/spec-driven-development)
- [GitHub Spec Kit](https://github.github.com/spec-kit/) — `/specify → /plan → /tasks`.
- [Kiro specs](https://kiro.dev/docs/specs/) — requirements → design → tasks.
- [Parsel](https://arxiv.org/abs/2212.10561) (NeurIPS 2023) — an LLM recursively decomposes a task
  into a hierarchy of functions with specs and tests.
- [Interpretable Context Methodology](https://arxiv.org/abs/2603.16021) (ICM, 2026) — not about
  refinement but about delivering context: stages as folders, a stage contract of
  `Inputs / Process / Outputs`, five context layers (identity, routing, stage contract, reference
  files, working artifacts), and a human editing the output at every stage boundary.
  [Repository](https://github.com/RinDig/Interpretable-Context-Methodology-ICM-).

## 4. How this maps onto our pipeline

| Pipeline layer | Event-B analogue | Spec type per Fowler | Verified by |
|----------------|------------------|----------------------|-------------|
| `rfcs/<id>.md` | M0, abstract machine and invariants | spec-first | human review |
| `events/` (EventCatalog) | M1, events and gluing invariant | spec-anchored | `npm run lint`, `npm run fitness` |
| `tests/` | proof obligations | spec-anchored | test run |
| `source/` | Mn, implementation | — | tests are green |

Ideas that can be carried over without formal proofs:

1. An explicit **Invariants** section in the RFC (for example, "reserved ≤ limit", "a plan is not created
   without a reservation").
2. **Traceability between layers** (analogue of the gluing invariant): which catalog event implements which
   RFC step, which test verifies which invariant.
3. The rule "new internal messages do not change the business state visible at the RFC level"
   (analogue of `refines skip`).
4. Tests and fitness functions instead of proof obligations — for example, a fitness function that checks that
   every RFC invariant is covered by at least one test.
5. **Recursion:** if a change affects an underlying service or library, its own
   `rfc → event → test → feature` cycle is run for it, and the parent's contract (assume/guarantee) becomes
   the input for the component's RFC.

## 5. The pipeline in ICM terms

| ICM layer | Here |
|-----------|------|
| 0. Identity (`CLAUDE.md`) | `CLAUDE.md` |
| 1. Routing (`CONTEXT.md`) | "Which file to read" in `CLAUDE.md`; per component, `source/<component>/CONTEXT.md` |
| 2. Stage contract | the step's `SKILL.md`: the *Inputs* table and the *Verify* section |
| 3. Reference (same for every run) | `.pipeline/config.yml`, `rfcs/TEMPLATE.md`, conventions, review rules, skill `references/` |
| 4. Working artifacts of a run | the task's RFC, catalog changes, tests and code on the `<step>/<task-id>` branches |

The difference from ICM: once merged, a task's working artifacts (catalog, tests, code) become
reference material for the next tasks. The pipeline is spec-anchored, not a factory of
independent runs.

ICM ideas implemented here:

- **Verify in the stage contract** — `npm run verify` checks each layer against every layer above
  it (`scripts/verify-layers.mjs`).
- **Incremental re-run** — `npm run pipeline:status` shows which branches have not merged the
  previous step and which RFC ids the ADR or the tests still lack.
- **Edit the source, not the output** — `/rules-from-review` learns from human edits on step
  branches (`npm run human-edits`) as well as from review comments; when an edit shows that a step
  lacked an input, the step itself changes (*Inputs*, *Verify*, the RFC template).
- **Recursive routing** — a component's `CONTEXT.md` and sub-tasks `<task-id>-<component>` with a
  *Parent contract* (assume/guarantee) that `npm run verify` checks against the parent RFC.

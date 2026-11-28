---
paths:
  - tests/**
  - scripts/**
---

# Rules for test harness and scripts (from code review)

## R-tests-001: A child process is finished on 'exit' or 'error'

When you `spawn` a process and wait for it, resolve on both `'exit'` and `'error'`
(ENOENT, EACCES come without `'exit'`), and still clean up what you started.
Why: `with-infra.ts` hung forever with Temporal and Redpanda running after a typo.

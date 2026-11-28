---
paths:
  - source/**
  - tests/**
---

# Rules for telemetry (from code review)

## R-obs-001: Span attributes from parsed values, never raw client input

`url.path` is the parsed pathname (no query string); attributes never carry unparsed
request data, which may contain personal data.
Why: `url.path` was set from `req.url`, so `?email=…` reached traces.
Automated: ESLint `no-restricted-syntax` forbids `req.url` (any `.url` member) inside a
`'url.path'` property in `source/`.

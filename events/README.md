# BNPL EventCatalog — minimal example

A minimal [EventCatalog](https://eventcatalog.dev) (core 5.15.0) catalog for a BNPL architecture.

## Running

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # static site in dist/
npm run lint     # frontmatter and link checks
npm run fitness  # architecture rules from fitness/
```

## What's inside

The catalog is currently empty: no domains, services, messages, channels or teams yet.
Add them under `domains/`, `channels/` and `teams/`; relationships between services are defined by the
`sends` / `receives` frontmatter fields, and EventCatalog draws the diagrams from them (`<NodeGraph />`).

The documentation is available locally: `node_modules/@eventcatalog/core/dist/docs/`.

# Code Quality Playground

Каждая задача проходит цепочку веток, на каждом шаге — свой скилл Claude Code
(`.claude/skills/`), аргумент — id задачи:

| Шаг | Скилл | Ветка (от какой) | Что меняется |
|-----|-------|------------------|--------------|
| 1 | `/rfc-create <task-id> [описание]` | `rfc/<task-id>` (от `main`) | `rfcs/<task-id>.md` |
| 2 | `/events-from-rfc <task-id>` | `event/<task-id>` (от `rfc/<task-id>`) | EventCatalog в `events/` |
| 3 | `/tests-from-events <task-id>` | `test/<task-id>` (от `event/<task-id>`) | интеграционные тесты в `tests/` |
| 4 | `/feature-from-tests <task-id>` | `feature/<task-id>` (от `test/<task-id>`) | код в `source/` |
| 5 | `/rules-from-review <task-id> [PR…]` | `check/<task-id>` (от `feature/<task-id>`) | правила из ревью: автопроверки (линтеры, Semgrep, CodeQL, dependency-cruiser, fitness…) или правила для агента в `.claude/rules/`; реестр — `docs/review-rules.md` |

```
rfcs/      RFC по задачам + шаблон
events/    EventCatalog (домены, сервисы, сообщения, схемы, fitness-правила)
tests/     интеграционные тесты
source/    код сервисов
docs/      реестр правил из ревью, теоретическая база
.claude/skills/
  rfc-create, events-from-rfc, tests-from-events, feature-from-tests,
  rules-from-review                                                    — пайплайн
  catalog-documentation-creator, fitness-functions                     — официальные скиллы EventCatalog
```

Официальные скиллы взяты из [event-catalog/skills](https://github.com/event-catalog/skills)
(MIT, commit `3968cc9`). Обновить: `npx skills add event-catalog/skills --skill catalog-documentation-creator`.

Как запускать каталог — см. [`events/README.md`](events/README.md).

Теоретическая база (пошаговое уточнение, Event-B, contract-based design, SDD): [`docs/refinement-background.md`](docs/refinement-background.md).

# Code Quality Playground

Один раз на репозиторий: `/pipeline-init` — уточняет стек, ставит инструменты для всех видов
тестирования и проверок, подстраивает скиллы и создаёт `.pipeline/initialized` (защита от повторного запуска).

Каждая задача проходит цепочку веток, на каждом шаге — свой скилл Claude Code
(`.claude/skills/`), аргумент — id задачи:

| Шаг | Скилл | Ветка (от какой) | Что меняется |
|-----|-------|------------------|--------------|
| 1 | `/rfc-create <task-id> [описание]` | `rfc/<task-id>` (от `main`) | `rfcs/<task-id>.md` (BDD-юзкейсы с id, инварианты, observability) |
| 2 | `/events-from-rfc <task-id>` | `event/<task-id>` (от `rfc/<task-id>`) | EventCatalog в `events/` + RFC как ADR в `events/adrs/` |
| 3 | `/tests-from-events <task-id>` | `test/<task-id>` (от `event/<task-id>`) | тесты в `tests/`: на каждый кейс black-box + observability, property / model-based |
| 4 | `/feature-from-tests <task-id>` | `feature/<task-id>` (от `test/<task-id>`) | код в `source/` с обязательными логами, трейсами, метриками; мутационное тестирование |
| 5 | `/rules-from-review <task-id> [PR…]` | `check/<task-id>` (от `feature/<task-id>`) | правила из ревью: автопроверки (линтеры, Semgrep, CodeQL, dependency-cruiser, fitness…) или правила для агента в `.claude/rules/`; реестр — `docs/review-rules.md` |

```
rfcs/      RFC по задачам + шаблон
events/    EventCatalog (домены, сервисы, сообщения, схемы, fitness-правила)
tests/     интеграционные тесты
source/    код сервисов
docs/      реестр правил из ревью, конвенции observability, теоретическая база
.pipeline/ стек и инструменты (config.yml), защита init
.claude/skills/
  rfc-create, events-from-rfc, tests-from-events, feature-from-tests,
  rules-from-review, pipeline-init                                     — пайплайн
  catalog-documentation-creator, fitness-functions                     — официальные скиллы EventCatalog
```

Официальные скиллы взяты из [event-catalog/skills](https://github.com/event-catalog/skills)
(MIT, commit `3968cc9`). Обновить: `npx skills add event-catalog/skills --skill catalog-documentation-creator`.

Как запускать каталог — см. [`events/README.md`](events/README.md).

Теоретическая база (пошаговое уточнение, Event-B, contract-based design, SDD): [`docs/refinement-background.md`](docs/refinement-background.md).

Ревью веток — в локальном Forgejo (MR открываются автоматически при push, `/rules-from-review` забирает из них комментарии и отвечает): [`docs/forgejo.md`](docs/forgejo.md).

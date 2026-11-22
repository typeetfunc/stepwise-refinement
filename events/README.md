# BNPL EventCatalog — минимальный пример

Минимальный каталог [EventCatalog](https://eventcatalog.dev) (core 5.15.0) для BNPL-архитектуры.

## Запуск

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # статический сайт в dist/
npm run lint     # проверка frontmatter и ссылок
npm run fitness  # архитектурные правила из fitness/
```

## Что внутри

```
teams/bnpl-platform.mdx                      команда-владелец
channels/bnpl.events/                        Kafka-топик bnpl.{env}.events
domains/Installments/index.mdx               домен рассрочек
  services/CustomersService/                 шлёт CreateInstallmentPlan, слушает InstallmentPlanCreated
  services/LimitsService/
    events/LimitReserved/                    событие + JSON Schema
  services/InstallmentsService/
    commands/CreateInstallmentPlan/          команда + JSON Schema
    events/InstallmentPlanCreated/           событие + JSON Schema
```

Связи между сервисами задаются полями `sends` / `receives` во frontmatter,
по ним EventCatalog сам рисует диаграммы (`<NodeGraph />`).

Документация лежит локально: `node_modules/@eventcatalog/core/dist/docs/`.

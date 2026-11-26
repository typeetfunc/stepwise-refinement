# Теоретическая база пайплайна: пошаговое уточнение и иерархические контракты

Пайплайн репозитория (`rfc → event → test → feature`, см. [README](../README.md)) — это
многослойная схема: спецификация на каждом шаге становится формальнее и в конце
превращается в реализацию. Когда сам код многоуровневый (оркестратор → микросервисы → либы),
нижележащие компоненты могут проходить тот же путь — схема становится фрактальной.

Обычный spec-driven development с LLM-агентами описывает 2–3 слоя (спека → код). Идеи
многослойного и рекурсивного уточнения давно разработаны в формальных методах и системной
инженерии. Ниже — основные источники.

## 1. Классика: спека уточняется слоями до кода

- **Stepwise refinement, Н. Вирт, 1971.** С этого всё началось: программа выводится из
  абстрактного описания серией уточнений.
  [Оригинал](https://john.cs.olemiss.edu/~hcc/csci658/notes/localcopy/WirthStepwiseRefinement.pdf),
  [разбор у Adrian Colyer](https://blog.acolyer.org/2016/10/14/program-development-by-stepwise-refinement/).
- **Event-B / B-method (Ж.-Р. Абриаль).** Ближе всего к нашей схеме: цепочка моделей
  M0 → M1 → … → Mn, каждая уточняет предыдущую и формально доказывается против неё;
  последняя транслируется в код. Есть декомпозиция: модель на каком-то уровне разрезается на
  подсистемы, и каждая дальше уточняется сама — это и есть фрактальность.
  [Decomposition Structures for Event-B](https://www.academia.edu/178226733/Decomposition_Structures_for_Event_B),
  [Refinement of Decomposed Models by Interface Instantiation](https://www.southampton.ac.uk/~tsh2n14/publications/journals/intfref-scp2014.pdf),
  [event-b.org](https://www.event-b.org/) (инструмент Rodin, туториалы).
- **Model-Driven Architecture (OMG).** Слои CIM → PIM → PSM → код, модель на каждом слое всё
  техничнее. [Обзор](https://en.wikipedia.org/wiki/Model-driven_architecture),
  [спеки OMG](https://www.omg.org/mda/specs.htm).

### Event-B подробнее

- **Context** — статика: множества, константы, аксиомы.
- **Machine** — переменные, **инварианты** (что всегда истинно) и **события**
  `when guard then action`.
- **Уточнение (refinement):** на нижнем слое появляются новые переменные, связанные с верхним
  **склеивающим инвариантом** (gluing invariant). Конкретное событие уточняет абстрактное:
  guard может только усилиться, эффект согласован с абстрактным. Новые события уточняют `skip`
  (ничего не меняют для верхнего уровня) и не должны крутиться бесконечно (*variant*).
- **Proof obligations** генерируются автоматически и закрываются доказателями или вручную.
- **Декомпозиция:** через общие переменные (Абриаль) или через общие события (Butler); каждая
  подмашина дальше уточняется независимо.
- Известное применение: линия 14 парижского метро (Météor, 1998), позже — системы управления
  поездами (CBTC) у Alstom, Siemens и др.

Пример на нашем домене:

```
M0 (абстракция, ≈ RFC)
  variables: reserved, limit
  invariant: reserved ≤ limit
  event CreatePlan(amount):
    when reserved + amount ≤ limit
    then reserved := reserved + amount

M1 (уточнение, ≈ EventCatalog)
  variables: pendingReservations, plans
  gluing invariant: reserved = sum(plans.amount)
  event ReserveLimit refines skip        // новое внутреннее событие
  event CreatePlan refines CreatePlan    // теперь в два шага, через LimitReserved
```

## 2. Фрактальность: контракты на каждом уровне иерархии

- **Contract-based design (Benveniste, Sangiovanni-Vincentelli и др.).** У каждого компонента
  есть контракт assume/guarantee. Контракт системы раскладывается на контракты подкомпонентов,
  и проверяется, что их композиция уточняет родительский. Дальше рекурсивно — по сути теория
  для «оркестратор → микросервисы → либы».
  [Multiple Viewpoint Contract-Based Specification and Design](https://www.arxiv.org/pdf/0706.1456),
  [лекции Berkeley EE249](https://chess.eecs.berkeley.edu:443/design/2012/lectures/EE249_17_Contracts.pdf),
  [Correct-by-construction requirement decomposition](https://arxiv.org/pdf/1909.02070),
  [Modular Assurance with Contract-Based Design](https://arxiv.org/pdf/2402.12804).
- **Системная инженерия:** requirements flow-down / allocation и V-модель. Требования верхнего
  уровня распределяются по подсистемам; у каждой подсистемы своя левая ветка V
  (требования → дизайн) и правая (интеграция → тесты).

## 3. Spec-driven development с LLM-агентами

- [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
  (martinfowler.com) — три уровня:
  - **spec-first** — спека пишется до кода для задачи, потом теряет значение;
  - **spec-anchored** — спека живёт после задачи и развивается вместе с фичей;
  - **spec-as-source** — человек правит только спеку, код целиком генерируется.
- [Thoughtworks Tech Radar: Spec-driven development](https://www.thoughtworks.com/radar/techniques/spec-driven-development)
- [GitHub Spec Kit](https://github.github.com/spec-kit/) — `/specify → /plan → /tasks`.
- [Kiro specs](https://kiro.dev/docs/specs/) — requirements → design → tasks.
- [Parsel](https://arxiv.org/abs/2212.10561) (NeurIPS 2023) — LLM рекурсивно раскладывает задачу
  на иерархию функций со спеками и тестами.

## 4. Как это ложится на наш пайплайн

| Слой пайплайна | Аналог в Event-B | Тип спеки по Фаулеру | Чем проверяется |
|----------------|------------------|----------------------|-----------------|
| `rfcs/<id>.md` | M0, абстрактная машина и инварианты | spec-first | ревью человеком |
| `events/` (EventCatalog) | M1, события и gluing invariant | spec-anchored | `npm run lint`, `npm run fitness` |
| `tests/` | proof obligations | spec-anchored | прогон тестов |
| `source/` | Mn, реализация | — | тесты зелёные |

Идеи, которые можно перенести без формальных доказательств:

1. Явный раздел **Invariants** в RFC (например, «зарезервировано ≤ лимит», «план не создаётся
   без резерва»).
2. **Трассировка между слоями** (аналог gluing invariant): какое событие каталога реализует какой
   шаг RFC, какой тест проверяет какой инвариант.
3. Правило «новые внутренние сообщения не меняют бизнес-состояние, видимое на уровне RFC»
   (аналог `refines skip`).
4. Тесты и fitness-функции вместо proof obligations — например, fitness-функция, проверяющая, что
   каждый инвариант RFC покрыт хотя бы одним тестом.
5. **Рекурсия:** если изменение затрагивает нижележащий сервис или либу, для него запускается
   свой цикл `rfc → event → test → feature`, а контракт родителя (assume/guarantee) становится
   входом для RFC компонента.

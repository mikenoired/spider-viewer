# 2026-12-15-fallow-audit: результат

## Поведение

- Что изменилось и зачем: выполнен read-only аудит Fallow; runtime-код, `package.json` и CI не менялись.
- Ссылка на task.md: `tasks/2026-12-15-fallow-audit/task.md`.
- Предъявляемое состояние исходников: commit `cb36d89f9d9bdd16f60c025fe5b57487d94b31d8`; рабочее дерево с заранее существующим `backup_2026-12-09_18-19-30.dump`.
- Что входило в рабочее дерево при проверке: tracked project files; `tasks/**` исключены из основного runtime scope как исторические артефакты.

Временный конфиг:

```json
{
	"minimumVersion": "3.54.0",
	"entry": ["src/start.ts", "public/sw.js"],
	"ignorePatterns": ["tasks/**", "src/routeTree.gen.ts", "public/vision/**", "backup_*.dump"],
	"duplicates": {
		"enabled": true,
		"mode": "mild",
		"minTokens": 80,
		"minLines": 8,
		"minOccurrences": 2,
		"ignoreDefaults": true,
		"ignoreImports": true
	},
	"typeAware": { "enabled": true, "projects": ["tsconfig.json"], "require": "best-effort" }
}
```

## Приемка

| Критерий | Реализация                                                                                                      | Доказательство                                                  | Результат   |
| -------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------- |
| AC-01    | Временный конфиг с `src/start.ts` и `public/sw.js`; TanStack/Vite/package entry points обнаружены автоматически | Combined report: 56 entry points, 184 файла                     | подтвержден |
| AC-02    | Выполнены combined и security проходы, результаты классифицированы ниже                                         | JSON reports в `/tmp` во время сессии; сводка ниже              | подтвержден |
| AC-03    | Файлы проекта не изменялись                                                                                     | `git status --short --branch`: только заранее существующий dump | подтвержден |

## Запуски

| Проверка / точная команда                                                                                                                                                                            | Среда и состояние кода                                    | Результат / код выхода                                     | Артефакт или необходимый фрагмент                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| `fallow doctor --root .`                                                                                                                                                                             | Bun 1.4.4, Fallow 3.54.0, без repo config                 | 0; setup готов                                             | zero-config defaults                                           |
| `fallow --root . --config /tmp/spider-viewer-fallow.json --type-aware --no-baseline --fail-on-parse-error --format json --pretty --json-file /tmp/spider-viewer-fallow-typed.json`                   | commit `cb36d89`; 184 файлов, type-aware companion 3.54.0 | 0; parse errors 0; findings не блокировались форматом JSON | 144 combined issues                                            |
| `fallow --root . --config /tmp/spider-viewer-fallow.json --production --type-aware --no-baseline --fail-on-parse-error --format json --pretty --json-file /tmp/spider-viewer-fallow-production.json` | production scope                                          | 0; parse errors 0                                          | 158 combined issues; health unchanged                          |
| `fallow security --root . --config /tmp/spider-viewer-fallow.json --format json --pretty --json-file /tmp/spider-viewer-fallow-security.json`                                                        | security candidates, не proof                             | 0                                                          | 30 candidates: 23 client-server-leak, 4 path-traversal, 3 ssrf |
| `fallow type-aware setup --yes && fallow type-aware status`                                                                                                                                          | пользовательский каталог, не repo dependency              | 0; companion available, protocol 13                        | type-aware включен; dynamic behavior остается partial          |

Последних изменений исходников после запусков нет. Невыполненные проверки: production bundle/runtime не проверен, поэтому security candidates не объявлены подтвержденными уязвимостями.

Секреты и чувствительные данные в артефакты не включались.

## Что реально стоит разобрать

### Приоритет 1 — зависимости и цикл

1. `src/lib/auth/server.ts:2` импортирует `cookie-es`, но `cookie-es` не заявлен прямой зависимостью. Сейчас он транзитивно приходит через `@tanstack/router-core`; это хрупко и сломается при изменении дерева зависимостей. Fallow: 1 `unlisted-dependency`.
2. Fallow считает неиспользуемыми прямые зависимости `@tanstack/react-router-ssr-query`, `@tanstack/react-table`, `tesseract.js-core`. В исходниках прямых импортов нет; проверить package intent и удалить, если они не нужны для bundler/assets.
3. Цикл: `src/lib/cable-map/task-attachments.server.ts:141` → динамический import `task-workflow.server.ts`, а `src/lib/cable-map/task-workflow.server.ts:40` импортирует `task-attachments.server.ts`. Стоит вынести общий matching/import helper в третий модуль.
4. `radix-ui` импортируется production-компонентами, но находится в `devDependencies` (`package.json:89`). Текущий Docker runtime копирует полный `node_modules`, поэтому немедленный runtime failure не доказан; классификация зависимости все равно неверна для production-only install.

### Приоритет 2 — dead code / API surface

Fallow нашел 6 неиспользуемых файлов:

- `scripts/seed-superusers.ts` — рядом используется `seed-superusers.mjs`;
- `src/components/cable-map/priority-room-lists-card.tsx`;
- `src/components/ui/button-group.tsx`;
- `src/components/ui/context-menu.tsx`;
- `src/components/ui/drawer.tsx`;
- `src/lib/cable-map/priority-list-kanban.server.ts`.

Также 96 unused exports и 6 unused types. Основные кластеры: `src/components/cable-map/cable-map-view/config.ts` (20), `src/lib/cable-map/shared.ts` (14), `src/components/ui/sidebar.tsx` (11), `src/components/ui/dropdown-menu.tsx` (8), `src/components/ui/field.tsx` (5). Удалять пачкой нельзя: часть — shadcn/Radix surface, часть может быть тестовой или framework-reflective. Сначала trace конкретных символов и ручная проверка.

### Приоритет 2 — complexity / change risk

Health: 112 функций выше порогов (`cyclomatic=20`, `cognitive=15`, `CRAP=30`), средняя maintainability 88.4. Самые заметные:

| Место                                                        | Функция                 | Cyclomatic | Cognitive |  CRAP |  LOC |
| ------------------------------------------------------------ | ----------------------- | ---------: | --------: | ----: | ---: |
| `src/lib/cable-map/task-workflow.server.ts:357`              | `matchParsedTaskCables` |         54 |       102 |  63.8 |  165 |
| `src/components/cable-map/cable-map-view/index.tsx:206`      | `CableMapView`          |         31 |       100 | 992.0 | 1156 |
| `src/components/cable-map/cable-task-import-card.tsx:48`     | `CableTaskImportCard`   |         50 |        69 |  58.4 |  394 |
| `src/lib/cable-map/document-ocr.ts:222`                      | `recognizePage`         |         39 |        61 | 367.5 |  149 |
| `src/components/cable-map/document-recognition.tsx:35`       | `DocumentRecognition`   |         47 |        55 |  54.5 |  435 |
| `src/lib/cable-map/task-document-marks.ts:183`               | `readCompletionTable`   |         28 |        40 |  30.6 |  110 |
| `src/components/cable-map/installation-kanban-board.tsx:184` | `TaskDialog`            |         23 |        40 | 552.0 |  373 |
| `src/lib/cable-map/task-document-marks.ts:58`                | `findColumnPluses`      |         31 |        36 | 238.6 |   73 |

Coverage здесь статически оценена Fallow, не реальная runtime coverage.

### Приоритет 3 — duplication

После более строгого порога `80 tokens / 8 lines`: 17 clone groups, 11 families, 571 duplicated lines из 29,014 (1.97%), 15 файлов с клонами. Наиболее полезные группы:

- одинаковая `getWorkbookExtension` в `src/lib/cable-map/import.server.ts:342` и `src/lib/cable-map/priority-room-lists.server.ts:30`;
- одинаковые auth form blocks в `src/components/auth/login-form.tsx:65`, `register-form.tsx:67`, `user-management-panel.tsx:224`;
- дублирование schema fragments в `src/lib/db/schema.ts` (несколько пар);
- одинаковый logger в `scripts/logger.mjs:3` и `src/lib/logger.ts:3`;
- одинаковая логика между `src/lib/installation/import.server.ts:822` и `src/lib/installation/progress-import.server.ts:263`.

### Security: только кандидаты, не подтверждение

Fallow дал 30 кандидатов. 23 `client-server-leak` идут через импорты `createServerFn`-модулей к `src/lib/auth/server.ts`/`history.server.ts`; это может быть false positive из-за TanStack Start server-function transform. Нужно проверить production bundle, а не добавлять suppressions вслепую.

Три группы sink-кандидатов требуют ручной проверки:

- `scripts/backup-db.ts:37,66` — пути генерируются через `mkdtemp` и фиксированные имена, поэтому generic path-traversal сигнал, вероятно, false positive;
- `public/sw.js:57,121` — fetch исходного browser request; scope service worker same-origin, generic SSRF сигнал, вероятно, false positive;
- `scripts/serve.mjs:200,228` — путь строится из URL и проверяется через `startsWith(clientDir)`; проверить URL dot-segment/encoded path cases и заменить на проверку через `path.relative`, если подтверждается обход.

### Ограничения анализа

- Архитектурные boundaries и policy rule packs не настроены, поэтому нулевые counts означают «не измерялось».
- Type-aware companion доступен, но report completeness `partial`; динамические imports/registrations требуют ручной проверки.
- `tasks/**` исключены, чтобы старые smoke/verification scripts не смешивались с application findings.

## Ревью и ограничения

- База сравнения и охват рабочего дерева: commit `cb36d89`; незакоммиченный dump не анализировался.
- Проход по требованиям: выполнены все AC-01..AC-03.
- Проход по качеству реализации: проверены entry points, dependency findings, cycle edges, representative security traces и существующие Docker/deployment assumptions.
- Независимое ревью: не требуется для read-only отчета; отдельного reviewer не запускал.
- Изменения тестов, эталонов, правил приемки и их основания: отсутствуют.
- Оставшиеся риски: runtime/security candidates и намерение зависимостей требуют отдельной проверки владельцем.
- Обновленные документы: этот `task.md` и `completion.md`.

## Итог

Статус: завершено.

Основание статуса: Fallow прогнан по согласованному полному application scope, JSON-результаты разобраны и ограничения раскрыты. Исправления намеренно не выполнялись.

Следующее действие: отдельная задача на triage dependency/cycle и ручная проверка security candidates; затем точечные fixes с релевантными тестами.

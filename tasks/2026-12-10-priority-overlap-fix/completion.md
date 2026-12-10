# 2026-12-10-priority-overlap-fix: результат

## Поведение

- Что изменилось и зачем:
  - На ветке `fix/priority-tasks-overlap` поверх `origin/main` (`1e06cdb`) собраны локально накопленные исправления: `711f491` (раскрытие замечаний), `6fe80b4` (сфокусированный просмотр замечаний) и `d3b497f` (перенос `e7cfbfd` — ширина колонок Kanban и доски монтажа).
  - Устранено наложение строк на интерактивной карте (`/app`, `CableMapView`): добавлен учёт приоритетных помещений (`priorityAuthors`), переносов длинных названий помещений и ручных помещений (`getPdfImportedRoomBlockHeightForRooms`, `getPdfManualRoomBlockHeightForRooms`, `formatMapRoomLabel`) в `config.ts`/`utils.ts`; в `level-band-view.tsx` строки используют `minmax(${row.height}px, auto)`; в `group-progress-sheet.tsx` и `manual-room-block.tsx` добавлены `h-full`, `w-full`, `min-w-0` и `wrap-anywhere` (исключая наложение ячеек внутри `grid-cols-2`).
  - Дополнительно усилены `InstallationKanbanBoard` (`min-w-0` на колонке и `ListCard`, `flex-1` в шапке карточки, `shrink-0` на иконке, `wrap-anywhere` на кнопках переходов, `min-w-0` в истории) и доска монтажа (`shrink-0` на `KksGroupCard` и иконке `InstallationColumn`, `min-w-0` на `ProcessingCard`).
- Ссылка на task.md: [task.md](task.md).
- Предъявляемое состояние исходников: база `d3b497f` (поверх `6fe80b4`, `711f491`, `1e06cdb`), SHA-256 вывода `git diff --binary -- src` — `f35b4dfa1ba5835018ce054ea69fc43e6f329f450e1904f6df72cfe2f25bf25e`.
- Что входило в рабочее дерево при проверке: 10 изменённых файлов `src/` и `tasks/2026-12-10-priority-overlap-fix/`.

## Приемка

| Критерий | Реализация                                                                                          | Доказательство                                                                                                             | Результат   |
| -------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------- |
| AC-01    | `installation-kanban-board.tsx` (`d3b497f` + `min-w-0`, `wrap-anywhere`, `shrink-0`)                | Chromium по `390, 768, 1024, 1280, 1700` px (super-admin + skm): 0 выходов за колонку, 0 наложений, 0 overflow             | подтвержден |
| AC-02    | `installation-board.tsx`, `installation-column.tsx`, `kks-group-card.tsx`, `processing-column.tsx`  | Chromium с 26 карточками и длинными KKS по 5 ширинам: 0 наложений, 0 сжатий и 0 переполнений                               | подтвержден |
| AC-03    | `config.ts`, `utils.ts`, `level-band-view.tsx`, `group-progress-sheet.tsx`, `manual-room-block.tsx` | Регрессионные тесты `utils.test.ts` (4 pass) + Chromium: `mapOverlaps: []`, `roomCellOverlaps: []`, `manualRowOverlaps: 0` | подтвержден |
| AC-04    | Единая ветка `fix/priority-tasks-overlap` от `origin/main`                                          | `git log origin/main..HEAD`, отправка в `origin` и создание PR в `main`                                                    | подтвержден |

## Запуски

| Проверка / точная команда                                                                | Среда и состояние кода | Результат / код выхода           | Артефакт или необходимый фрагмент                                  |
| ---------------------------------------------------------------------------------------- | ---------------------- | -------------------------------- | ------------------------------------------------------------------ |
| `bun run lint:check`                                                                     | Bun 1.4.4              | Код 0 (3 прежних предупреждения) | `oxlint` 0 ошибок; `bun fmt --check`: All 297 files are formatted  |
| `bun run typecheck`                                                                      | Bun 1.4.4              | Код 0                            | Без ошибок TypeScript                                              |
| `AUTH_TEST_DATABASE_URL=… bun run test`                                                  | Bun 1.4.4 + PG 15      | Код 0: 118 pass, 42 skip         | `utils.test.ts`: 4 pass (до правки целевой тест падал: 172 < 326)  |
| `APP_TEST_DATABASE_URL=… bun run test:integration`                                       | Bun 1.4.4 + PG 15      | Код 0: 29 pass, 7 skip           | Интеграционные сценарии workflow, документов и монтажа             |
| `STORAGE_TEST_DATABASE_URL=… bun test --timeout 120000 test/integration/storage.test.ts` | Bun 1.4.4 + PG 15      | Код 0: 3 pass, 2 skip            | Пропуски — опциональные S3/Redis проверки без переменных окружения |
| `bun run build`                                                                          | Bun 1.4.4              | Код 0                            | Подготовка ассетов OCR + production-сборка `dist/`                 |
| `git diff --check`                                                                       | Рабочее дерево         | Код 0                            | Без пробельных ошибок                                              |
| Chromium (`verify-all-layouts.mjs` на `bun ./scripts/serve.mjs`)                         | Сборка `dist/` + PG 15 | Код 0                            | Все 5 ширин для `/app`, `TaskDialog`, `skm`, `/app/installation`   |

- Для дефекта: на `6fe80b4` все 7 карточек `#kanban` выходили за пределы колонки 220,8 px до 844 px (+638 px); на `4dc79a4` строки приоритетных помещений на карте накладывались на 78,1 px и ручные помещения на ~41–93 px; регрессионный тест `utils.test.ts` падал до правки (`172 < 326`). После правки все проверки прошли.
- Невыполненные, недоступные и непройденные проверки: опциональные `STORAGE_TEST_S3` / `STORAGE_TEST_REDIS_URL` пропущены (2 теста в `storage.test.ts`, S3/Redis не настраивались); `bun run db:migrate` на пустой БД не перепроверялся (согласно прежней фиксации в `tasks/2026-12-10-received-remark-details/completion.md`, путь проекта — `db:push` и `predeploy`, последний проверен повторно).
- Секреты и чувствительные данные в артефактах удалены: использовались синтетические тестовые учётные записи и временная БД.

## Ревью и ограничения

- База сравнения и охват рабочего дерева: весь diff от `origin/main` (`1e06cdb`) через `711f491`, `6fe80b4`, `d3b497f` и текущие правки `src/`.
- Проход по требованиям: `AC-01`–`AC-04` покрыты unit-тестами, интеграцией и браузерными замерами.
- Проход по качеству реализации: дублирование обрезки названия помещения вынесено в `formatMapRoomLabel`; алгоритм упаковки строк переиспользуется в `estimateWrappedLineCount`.
- Независимое ревью: не проводилось (выполнена самопроверка diff по требованиям и реализации).
- Оставшиеся риски: при автоматической сборке на Railway по-прежнему требуется доступность внешних URL моделей OCR в `prepare-ocr-assets.mjs`; слияние PR в `main` и деплой остаются за пределами текущей задачи до подтверждения владельцем.

## Итог

Статус: завершено.

Основание статуса: все критерии `AC-01`–`AC-04` и обязательные проверки (`lint:check`, `typecheck`, `test`, `test:integration`, `storage.test.ts`, `build`, `git diff --check`, Chromium) подтверждены на финальном состоянии кода.

Следующее действие, если необходимо: проверить и при одобрении влить PR ветки `fix/priority-tasks-overlap` в `main`.

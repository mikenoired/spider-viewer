# Исправление приоритетных находок Fallow: результат

[Задача](task.md). База `cb36d89`; проверки выполнены на рабочем дереве после изменений, без коммита. Прежние dump и отчёт аудита не изменялись.

| Критерий | Изменение и доказательство | Результат |
| --- | --- | --- |
| AC-01 | `src/lib/auth/server.ts` берёт тип параметра из `setCookie`; runtime `radix-ui` перенесён, `@tanstack/react-router-ssr-query`, `@tanstack/react-table` и прямая запись `tesseract.js-core` удалены из `package.json` и пересчитанного `bun.lock`. Frozen install и typecheck прошли; OCR по-прежнему разрешает ядро 7.0.0 относительно своего worker, три варианта ядра присутствуют в сборке. | Подтверждён |
| AC-02 | `src/lib/cable-map/task-import.server.ts` используется и workflow, и вложениями. Алгоритм сопоставления и SQL записи комментария перенесены без изменения; транзакции остаются в вызывающих модулях. Fallow: 0 циклов; 22 unit-теста и 28 интеграций прошли. | Подтверждён |
| AC-03 | В отдельной свежей production-сборке проверены 47 JS-чанков приложения: признаки чтения серверных переменных auth/Redis и контрольные значения не найдены в клиентской части; положительный контроль — серверные признаки найдены в серверной части. | Подтверждён для проверенной сборки |

## Проверки

- `bun install --frozen-lockfile` — 0. Bun сообщил об одном заблокированном postinstall; подготовка OCR и сборка после установки прошли.
- `bun run typecheck`, `bun x oxlint` для пяти затронутых TS-файлов и `bun fmt --check` для них и `package.json` — 0.
- `bun test src/lib/cable-map/task-workflow.server.test.ts src/lib/cable-map/task-workflow-analysis.server.test.ts` — 22/22.
- PostgreSQL 16, отдельный локальный процесс и база `spider_test`. `bun run db:push --force` применил схему только в этой базе. `AUTH_TEST_DATABASE_URL=… bun test src/lib/auth/server.test.ts` — 10/10; `APP_TEST_DATABASE_URL=… bun test --timeout 120000 test/integration/documents.test.ts test/integration/workflow.test.ts` — 28/28. Реальный S3 не использован; тесты документов подменяют архивирование, но выполняют запросы к реальной PostgreSQL.
- `bun run prepare:ocr-assets` и `bun x vite build --outDir <временный каталог>/dist` — 0. Предыдущий `dist` не использовался как доказательство. Проверка не раскрывала значения переменных окружения.
- `fallow --root . --config /tmp/spider-viewer-fallow.json --type-aware --no-cache --no-baseline --fail-on-parse-error --format json --output-file <отчёт>` — 0 ошибок парсинга и 0 циклов, пустые списки `unlisted_dependencies`, `unused_dependencies` и `dev_dependencies_in_production`. Остальные сигналы статического анализа не подавлялись.

## Что не менялось

- Тревоги Service Worker не доказывают SSRF: это браузерный `fetch` со штатным фильтром origin; build-time загрузка OCR-моделей получает URL из заданного в скрипте списка. Сигналы резервного копирования относятся к временным путям и локальной CLI-операции, не к HTTP-входу.
- Кандидат в `scripts/serve.mjs` не подтверждён как доступ к файлу за пределами каталога сборки: URL нормализуется, перед объединением не производится дополнительное декодирование. Префиксная проверка не заменяет проверку принадлежности пути в общем случае. Серверный обработчик не менялся; не проводились попытки обхода.
- 112 пороговых находок по сложности, остальные unused exports и дубли не являются исправленными дефектами. Сложность сопоставления от переноса модуля не менялась.

Статус: завершено в заявленной области. Production-деплой и изменение правил CI не выполнялись.

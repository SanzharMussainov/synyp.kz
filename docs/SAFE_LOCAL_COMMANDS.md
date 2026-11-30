# Безопасные локальные команды Synyp

> Актуально на 8 ноября 2026 года (ветка `claude/schema-safety-week-anchor`). Обновляйте при изменении скриптов, compose-файлов или схемы БД.

Основная локальная БД `toptap_dev` содержит данные владельца и находится на 10 миграциях. Код веток `feature/teacher-avatars-reviews` и `claude/handoff-stabilization` ожидает 13 миграций. Такой код нельзя запускать против `toptap_dev` до отдельно согласованного переноса схемы.

## Встроенные предохранители

Добавлены в ветке `claude/schema-safety-week-anchor`. На ветках без неё их нет.

| Где                                                              | Что делает                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/health`                                                    | `ready: false` (503), если в БД нет обязательной миграции этой версии, есть незавершённая или неизвестная применённая миграция. Клиент видит только `ready`; причина — в журнале сервера                                                                     |
| `npm run dev`, `npm run start`                                   | Перед запуском читают окружение как Next.js (включая `.env.local`) и сверяют миграции БД с веткой. При несовпадении или невозможности проверки запуск останавливается. Для `synyp_test` проверка пропускается                                                |
| `npm run db:schema-check`                                        | Отчёт только для чтения: какие миграции применены, каких нет, совпадают ли контрольные суммы. Подключение: `SCHEMA_CHECK_DATABASE_URL`, иначе мигратор из `.env.migrate.local`, иначе `.env.local`                                                           |
| `npm run db:rehearse-main`                                       | Только читает остановленный том `toptap_dev`: копирует его в память временного контейнера, мигрирует копию со своими паролями, сверяет и удаляет. Основную БД не меняет                                                                                      |
| `npm run db:migrate-main -- --after-verified-rehearsal`          | **Меняет `toptap_dev`** (разрешено 13 ноября 2026 года): резервная копия, миграции, права, роль `synyp_finance_admin`. Только при остановленном приложении и после репетиции; см. `docs/MAIN_DB_MIGRATION_RUNBOOK.md`                                        |
| `npm run db:migrate-main -- --after-verified-rehearsal --update` | **Меняет `toptap_dev`**: следующие миграции уже перенесённой базы (впервые — миграция 26, 30 ноября 2026 года, по поручению владельца). Те же предохранители и проверки, резервная копия; пароли не меняются, `.env.finance-admin.local` не перезаписывается |
| `npm run local:release`                                          | Собирает релиз коммита в `%LOCALAPPDATA%\Synyp\releases`; `-- --activate` делает его текущим только при совпадении миграций с `toptap_dev`                                                                                                                   |
| `npm run release:images`                                         | Собирает образы из `git archive HEAD` и проверяет слои на секреты; требует чистое дерево; ничего не отправляет                                                                                                                                               |
| `prisma migrate dev`, `migrate reset`, `db push`                 | Против БД с именем `toptap_dev` завершаются ошибкой до запуска Prisma. `migrate deploy` не затронут                                                                                                                                                          |
| `npm run test:http`                                              | Только `synyp_test` на `127.0.0.1:5434` и свой сервер на `127.0.0.1:3002`; нужна сборка `.next`, сделанная с тестовым `DATABASE_URL`                                                                                                                         |
| `npm run avatars:cleanup`                                        | Требует явный `SYNYP_AVATAR_ROOT` и совместимую схему; без `--apply` только считает файлы                                                                                                                                                                    |
| `npm run reviews:remind`                                         | Вне `synyp_test` требует `--confirm` и совместимую схему                                                                                                                                                                                                     |
| Каталог фотографий по умолчанию                                  | Для `synyp_test` без `SYNYP_AVATAR_ROOT` приложение отказывается работать с фотографиями                                                                                                                                                                     |
| `npm run local:start`                                            | Без закреплённого релиза сборку из папки проекта запускает только при `SYNYP_LOCAL_ALLOW_PROJECT_BUILD=1`                                                                                                                                                    |

Новое право `synyp_runtime` читать `migration_name`, `finished_at` и `rolled_back_at` таблицы `_prisma_migrations` даёт `ops/postgres/runtime-grants.sql`. В `toptap_dev` его пока нет: до согласованного переноса схемы `npm run dev` на этой ветке против `toptap_dev` останавливается с кодом 42501, а новая сборка не станет готовой.

## Окружения на машине владельца

| Окружение                 | Где                                                                                                                    | Подключение                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Основная БД `toptap_dev`  | Docker-проект `toptap-dev`, сервис `db`, том `toptap-dev_postgres_data`, порт `127.0.0.1:5433` из `compose.local.yaml` | `.env.local` → `synyp_runtime`; `.env.migrate.local` → `synyp_migrator`; `.env.docker` → DBA `toptap_dev` и пароль runtime |
| Тестовая БД `synyp_test`  | Тот же проект, сервис `test-db`, tmpfs, порт `127.0.0.1:5434`                                                          | Синтетический пароль, закреплён в тестовых скриптах                                                                        |
| Mailpit                   | Сервис `mailpit`, интерфейс `127.0.0.1:8025`, SMTP `127.0.0.1:1025`                                                    | —                                                                                                                          |
| Приложение на основной БД | `127.0.0.1:3001`, процесс Windows из `%LOCALAPPDATA%\Synyp\releases\3306793…` (10 миграций), без автозапуска           | `npm run local:start`, `local:status`, `local:stop`                                                                        |
| Dev-контейнер `app`       | Сервис `app` в `compose.yaml`, `127.0.0.1:3000`, исходники текущей ветки примонтированы                                | `synyp_runtime@db:5432/toptap_dev`                                                                                         |

Next.js сам загружает `.env.local` в `next dev`, `next build` и `next start`. Поэтому `npm run dev`, `npm run build` и `npm run start` без явного `DATABASE_URL` работают с основной БД.

## Код с 13 миграциями против БД с 10

Проверено по коду, не запускалось:

- Общий SQL-фрагмент каталога `publicCte()` в `src/modules/catalog/service.ts` читает таблицу `TeacherContribution` (фото, сумма оценок, число отзывов). В `toptap_dev` её нет, поэтому запросы падают с ошибкой «relation does not exist».
- Затронуты главная страница, `/groups`, страницы групп, преподавателей, городов и предметов, `sitemap.xml`, подача заявки (`src/modules/applications/service.ts` тоже использует `publicCte()`), страницы отзывов, `/api/avatars/*` и `/api/contributions`.
- До ветки `claude/schema-safety-week-anchor` `/api/health` проверял только таблицу `CommissionPolicy` и возвращал `ready: true`. `local:start` и другие проверки health сообщат о готовности, хотя каталог не работает.
- Данные не портятся: запросы к новым таблицам падают до записи. Опасны простой каталога и попытка «починить» его миграцией основной БД. Миграции `toptap_dev` разрешает только владелец.

## Безопасные команды

| Команда                                                                                                | Что делает                                                                                                             | Почему безопасна                                                                                                |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run test:env`                                                                                     | Поднимает `test-db` и `mailpit`                                                                                        | Только эти сервисы, флаги `--no-deps --no-recreate`                                                             |
| `npm test`                                                                                             | Миграции и интеграционные тесты                                                                                        | `scripts/test-db.mjs` пропускает только `synyp_test` на `127.0.0.1:5434`                                        |
| `npm run test:e2e`                                                                                     | Playwright на `127.0.0.1:3003`                                                                                         | Фиксированный `DATABASE_URL` на 5434, временный `SYNYP_AVATAR_ROOT`, проверка `guard()`                         |
| `npm run test:catalog:http`                                                                            | HTTP-проверка каталога на `127.0.0.1:3002`                                                                             | Фиксированная `synyp_test`                                                                                      |
| `npm run test:schema-compat`                                                                           | Настоящий `prisma migrate deploy` 10 и всех миграций во временную `synyp_compat`, затем `prisma migrate diff` к схеме  | Только test-db на 127.0.0.1:5434; временная БД удаляется                                                        |
| `SYNYP_PROBE_WEEK_SQL=1` / `SYNYP_PROBE_LEDGER_SQL=1` + `npm test -- tests/finance.test.ts -t PROBE`   | Диагностические SQL-пробы подделок от имени `synyp_runtime`; падение `LEDGER-PROBE` означает подтверждённую уязвимость | Только изолированная `synyp_test`; после прогона удалить переменные окружения                                   |
| `npm run test:all`                                                                                     | test:env, db:generate, typecheck, lint, build, test, test:e2e                                                          | Подставляет тестовые адреса БД и отключает локальный мигратор. Перезаписывает `.next` в папке проекта, см. ниже |
| `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run db:generate`                     | Статические проверки и генерация клиента Prisma                                                                        | Без подключения к БД                                                                                            |
| `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml up -d db test-db mailpit` | Запускает существующую основную БД и тестовые сервисы                                                                  | Данные не меняются; сервис `app` не поднимается                                                                 |
| `npm run local:status`                                                                                 | Проверяет процесс на 3001 и health                                                                                     | Только чтение                                                                                                   |
| `npm run local:start`, `npm run local:stop`                                                            | Запуск и остановка закреплённого релиза `3306793` на 3001                                                              | Релиз совместим с 10 миграциями; останавливается только опознанный процесс Synyp                                |

Сборка для проверки — только с тестовым адресом БД, как в `test:all`. PowerShell:

```powershell
$env:DATABASE_URL = 'postgresql://unavailable@127.0.0.1:5434/synyp_test'
npm run build
Remove-Item Env:DATABASE_URL
```

## Команды, требующие осторожности

| Команда                                      | Риск                                                                                                                                                                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build` без `DATABASE_URL`           | Подхватывает `.env.local`; сборка текущей ветки ложится в `.next` проекта                                                                                                                                                                 |
| `npm run local:start` без каталога релиза    | Если нет `%LOCALAPPDATA%\Synyp\releases\3306793…\start-local-weekly.cjs`, `scripts/local-app.ps1` запускает `.next` из папки проекта против `toptap_dev`. После `npm run build` или `test:all` на ветке с 13 миграциями каталог сломается |
| `npm run setup:local`                        | Переписывает `.env.docker` и `.env.local`: значения сохраняются, комментарии и порядок теряются. Сначала сделайте копию                                                                                                                   |
| `npm run mail:send`                          | Отправляет очередь `toptap_dev` в Mailpit и меняет её состояние                                                                                                                                                                           |
| `npm run retention:cleanup`                  | Удаляет из `toptap_dev` истёкшие сессии, токены, счётчики и письма                                                                                                                                                                        |
| `node scripts/backup-teacher-acceptance.mjs` | Читает том основной БД (только при остановленном контейнере) и пишет зашифрованные копии в `%LOCALAPPDATA%\Synyp\recovery`. Запускать по согласованию                                                                                     |
| E2E с `E2E_USE_RUNTIME_IMAGE=1`              | Создаёт тома `synyp-avatar-test-*` и контейнеры `synyp-avatar-restore-*`, которые не удаляются автоматически. Удалять только по точному имени                                                                                             |

## Запрещено без разрешения владельца

| Команда                                                                                                                                                          | Последствие                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`, `npm run start`, `next dev`, `next start` на ветке с 13 миграциями                                                                                | Код с 13 миграциями работает против `toptap_dev` через `.env.local`: каталог и заявки падают                                                                                                                                                                |
| `docker compose ... up` без списка сервисов, `docker compose --env-file .env.docker up --build -d`                                                               | Поднимает dev-контейнер `app` текущей ветки против `toptap_dev`                                                                                                                                                                                             |
| `SYNYP_USE_LOCAL_MIGRATOR=1 npm run db:migrate`, `prisma migrate deploy` с адресом основной БД                                                                   | Применяет миграции к `toptap_dev`                                                                                                                                                                                                                           |
| `npm run db:dev`, `prisma migrate dev`, `prisma migrate reset`, `prisma db push` против `toptap_dev`                                                             | Может сбросить схему и удалить данные                                                                                                                                                                                                                       |
| `docker compose ... down -v`, `docker volume rm toptap-dev_postgres_data`, `docker volume prune`, `docker system prune --volumes`, очистка данных Docker Desktop | Удаляет основную БД                                                                                                                                                                                                                                         |
| `npm run admin:bootstrap`, `seed:demo`, `test:http`, `retention:policy`, `reviews:remind`, `avatars:cleanup` с `.env.local`                                      | Пишут в `toptap_dev` (пользователи, демо-каталог, политика, очередь) или удаляют файлы фотографий                                                                                                                                                           |
| `npm run admin:operator -- <команда> --confirm-database=toptap_dev`                                                                                              | Меняет роли, пароли и второй фактор администраторов в основной БД. Без `--confirm-database` команда работает только с изолированной `synyp_test`                                                                                                            |
| `npm run finance:admin -- <all, reviews, transfers, actions, revisions или issue> --email=… --confirm-database=toptap_dev`                                       | Записывает решения по декларациям, банковским поступлениям, отмене ведомостей, спорам и пересмотру недели и выпускает ведомости в основной БД (роль `synyp_finance_admin`, код TOTP). Без `--confirm-database` работает только с изолированной `synyp_test` |
| `scripts/rotate-local-dba.mjs`, `scripts/cutover-local-roles.mjs`, `scripts/restrict-local-runtime.mjs`                                                          | Меняют пароли, роли и права основной БД                                                                                                                                                                                                                     |

`avatars:cleanup` удаляет из каталога фотографий все файлы, на которые нет ссылок в подключённой БД. Без `SYNYP_AVATAR_ROOT` каталог по умолчанию (`%USERPROFILE%\.synyp\avatars`) общий для всех окружений, и очистка с другой БД удалит чужие фотографии. Для каждого окружения задавайте свой `SYNYP_AVATAR_ROOT`.

## Остановка без потери данных

```powershell
docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml stop
```

`down` без `-v` тоже сохраняет основную БД. Тестовая БД в tmpfs при остановке очищается — это ожидаемо.

# Безопасные локальные команды Synyp

> Актуально на 7 ноября 2026 года. Обновляйте при изменении скриптов, compose-файлов или схемы БД.

Основная локальная БД `toptap_dev` содержит данные владельца и находится на 10 миграциях. Код веток `feature/teacher-avatars-reviews` и `claude/handoff-stabilization` ожидает 13 миграций. Такой код нельзя запускать против `toptap_dev` до отдельно согласованного переноса схемы.

## Окружения на машине владельца

| Окружение                 | Где                                                                                                                    | Подключение                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Основная БД `toptap_dev`  | Docker-проект `toptap-dev`, сервис `db`, том `toptap-dev_postgres_data`, порт `127.0.0.1:5433` из `compose.local.yaml` | `.env.local` → `synyp_runtime`; `.env.migrate.local` → `synyp_migrator`; `.env.docker` → DBA `toptap_dev` и пароль runtime |
| Тестовая БД `synyp_test`  | Тот же проект, сервис `test-db`, tmpfs, порт `127.0.0.1:5434`                                                          | Синтетический пароль, закреплён в тестовых скриптах                                                                        |
| Mailpit                   | Сервис `mailpit`, интерфейс `127.0.0.1:8025`, SMTP `127.0.0.1:1025`                                                    | —                                                                                                                          |
| Приложение на основной БД | `127.0.0.1:3001`, процесс Windows из `%LOCALAPPDATA%\Synyp\releases\44c9b81…` (10 миграций), без автозапуска           | `npm run local:start`, `local:status`, `local:stop`                                                                        |
| Dev-контейнер `app`       | Сервис `app` в `compose.yaml`, `127.0.0.1:3000`, исходники текущей ветки примонтированы                                | `synyp_runtime@db:5432/toptap_dev`                                                                                         |

Next.js сам загружает `.env.local` в `next dev`, `next build` и `next start`. Поэтому `npm run dev`, `npm run build` и `npm run start` без явного `DATABASE_URL` работают с основной БД.

## Код с 13 миграциями против БД с 10

Проверено по коду, не запускалось:

- Общий SQL-фрагмент каталога `publicCte()` в `src/modules/catalog/service.ts` читает таблицу `TeacherContribution` (фото, сумма оценок, число отзывов). В `toptap_dev` её нет, поэтому запросы падают с ошибкой «relation does not exist».
- Затронуты главная страница, `/groups`, страницы групп, преподавателей, городов и предметов, `sitemap.xml`, подача заявки (`src/modules/applications/service.ts` тоже использует `publicCte()`), страницы отзывов, `/api/avatars/*` и `/api/contributions`.
- `/api/health` проверяет только таблицу `CommissionPolicy` и вернёт `ready: true`. `local:start` и другие проверки health сообщат о готовности, хотя каталог не работает.
- Данные не портятся: запросы к новым таблицам падают до записи. Опасны простой каталога и попытка «починить» его миграцией основной БД. Миграции `toptap_dev` разрешает только владелец.

## Безопасные команды

| Команда                                                                                                | Что делает                                                    | Почему безопасна                                                                                                |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run test:env`                                                                                     | Поднимает `test-db` и `mailpit`                               | Только эти сервисы, флаги `--no-deps --no-recreate`                                                             |
| `npm test`                                                                                             | Миграции и интеграционные тесты                               | `scripts/test-db.mjs` пропускает только `synyp_test` на `127.0.0.1:5434`                                        |
| `npm run test:e2e`                                                                                     | Playwright на `127.0.0.1:3003`                                | Фиксированный `DATABASE_URL` на 5434, временный `SYNYP_AVATAR_ROOT`, проверка `guard()`                         |
| `npm run test:catalog:http`                                                                            | HTTP-проверка каталога на `127.0.0.1:3002`                    | Фиксированная `synyp_test`                                                                                      |
| `npm run test:all`                                                                                     | test:env, db:generate, typecheck, lint, build, test, test:e2e | Подставляет тестовые адреса БД и отключает локальный мигратор. Перезаписывает `.next` в папке проекта, см. ниже |
| `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run db:generate`                     | Статические проверки и генерация клиента Prisma               | Без подключения к БД                                                                                            |
| `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml up -d db test-db mailpit` | Запускает существующую основную БД и тестовые сервисы         | Данные не меняются; сервис `app` не поднимается                                                                 |
| `npm run local:status`                                                                                 | Проверяет процесс на 3001 и health                            | Только чтение                                                                                                   |
| `npm run local:start`, `npm run local:stop`                                                            | Запуск и остановка закреплённого релиза `44c9b81` на 3001     | Релиз совместим с 10 миграциями; останавливается только опознанный процесс Synyp                                |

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
| `npm run local:start` без каталога релиза    | Если нет `%LOCALAPPDATA%\Synyp\releases\44c9b81…\start-local-weekly.cjs`, `scripts/local-app.ps1` запускает `.next` из папки проекта против `toptap_dev`. После `npm run build` или `test:all` на ветке с 13 миграциями каталог сломается |
| `npm run setup:local`                        | Переписывает `.env.docker` и `.env.local`: значения сохраняются, комментарии и порядок теряются. Сначала сделайте копию                                                                                                                   |
| `npm run mail:send`                          | Отправляет очередь `toptap_dev` в Mailpit и меняет её состояние                                                                                                                                                                           |
| `npm run retention:cleanup`                  | Удаляет из `toptap_dev` истёкшие сессии, токены, счётчики и письма                                                                                                                                                                        |
| `node scripts/backup-teacher-acceptance.mjs` | Читает том основной БД (только при остановленном контейнере) и пишет зашифрованные копии в `%LOCALAPPDATA%\Synyp\recovery`. Запускать по согласованию                                                                                     |
| E2E с `E2E_USE_RUNTIME_IMAGE=1`              | Создаёт тома `synyp-avatar-test-*` и контейнеры `synyp-avatar-restore-*`, которые не удаляются автоматически. Удалять только по точному имени                                                                                             |

## Запрещено без разрешения владельца

| Команда                                                                                                                                                          | Последствие                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev`, `npm run start`, `next dev`, `next start` на ветке с 13 миграциями                                                                                | Код с 13 миграциями работает против `toptap_dev` через `.env.local`: каталог и заявки падают      |
| `docker compose ... up` без списка сервисов, `docker compose --env-file .env.docker up --build -d`                                                               | Поднимает dev-контейнер `app` текущей ветки против `toptap_dev`                                   |
| `SYNYP_USE_LOCAL_MIGRATOR=1 npm run db:migrate`, `prisma migrate deploy` с адресом основной БД                                                                   | Применяет миграции к `toptap_dev`                                                                 |
| `npm run db:dev`, `prisma migrate dev`, `prisma migrate reset`, `prisma db push` против `toptap_dev`                                                             | Может сбросить схему и удалить данные                                                             |
| `docker compose ... down -v`, `docker volume rm toptap-dev_postgres_data`, `docker volume prune`, `docker system prune --volumes`, очистка данных Docker Desktop | Удаляет основную БД                                                                               |
| `npm run admin:bootstrap`, `seed:demo`, `test:http`, `retention:policy`, `reviews:remind`, `avatars:cleanup` с `.env.local`                                      | Пишут в `toptap_dev` (пользователи, демо-каталог, политика, очередь) или удаляют файлы фотографий |
| `scripts/rotate-local-dba.mjs`, `scripts/cutover-local-roles.mjs`, `scripts/restrict-local-runtime.mjs`                                                          | Меняют пароли, роли и права основной БД                                                           |

`avatars:cleanup` удаляет из каталога фотографий все файлы, на которые нет ссылок в подключённой БД. Без `SYNYP_AVATAR_ROOT` каталог по умолчанию (`%USERPROFILE%\.synyp\avatars`) общий для всех окружений, и очистка с другой БД удалит чужие фотографии. Для каждого окружения задавайте свой `SYNYP_AVATAR_ROOT`.

## Остановка без потери данных

```powershell
docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml stop
```

`down` без `-v` тоже сохраняет основную БД. Тестовая БД в tmpfs при остановке очищается — это ожидаемо.

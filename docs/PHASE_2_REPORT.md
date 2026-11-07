# Отчёт этапа 2 — synyp.kz

> **Исторический документ.** Отчёт этапа 2 (2 ноября 2026 года). Фиксирует состояние на дату и не обновляется. Текущее состояние — [STATUS.md](STATUS.md), правила — [AGENTS.md](../AGENTS.md) и [BUSINESS_RULES.md](../BUSINESS_RULES.md).

Дата: 2 ноября 2026 (Asia/Qyzylorda). Этап 1 принят и зафиксирован отдельным коммитом `000619b` (`chore: finalize phase 1 branding and accepted dependency debt`). Этап 3 не начат, production не развёртывался.

## Реализовано

- Prisma 7 / PostgreSQL 17, версия миграции `202611020001_phase2`, индексы, enum ролей, нормализация email, SQL CHECK для комиссионного снимка и сроков хранения.
- Регистрация родителей и преподавателей с явным согласием; имя преподавателя обязательно. Данные детей не запрашиваются.
- Argon2id (64 MiB, timeCost 3, parallelism 1), вход и серверные сессии Better Auth, выход, отзыв сессий при сбросе пароля.
- Подтверждение email, повторное письмо и восстановление пароля; хешированные одноразовые токены и транзакционное погашение.
- Зашифрованная почтовая очередь, только локальный Mailpit, серверная команда отправки. Реальный SMTP заблокирован.
- PostgreSQL rate limiting с атомарными счётчиками, CSRF-проверка Origin, ограничение тела запроса, русские безопасные ответы без приватных логов.
- Серверное разграничение ролей, собственный профиль, запрет клиентского изменения роли/email/чужого userId, проверка блокировки аккаунта.
- Интерактивный bootstrap первого администратора с сокрытием пароля и запретом повторного создания.
- Запрос удаления аккаунта, настраиваемые предлагаемые сроки хранения, очистка только истёкших технических записей.
- Опорные модели Group и ParentGroupRelationship и документация будущих миграций; API групп, заявок и финансов отсутствуют.
- Место для будущего зашифрованного TOTP и recovery hashes; явный запрет production-auth до реализации MFA. Это не действующая MFA.

## Выполненные команды

| Команда                                                                                                                                       | Результат                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `npm install better-auth@1.7.15 @prisma/client@7 @prisma/adapter-pg@7 pg argon2 zod nodemailer dotenv --fetch-retries=0`                      | Успешно; добавлены новые runtime-зависимости                                                                               |
| `npm install -D prisma@7.10.1 vitest@4 tsx @types/pg @types/nodemailer --fetch-retries=0`                                                     | Внутренняя ошибка npm `edgesOut`; не успешная установка                                                                    |
| `npm install -D prisma@7.10.1 vitest@5.0.5 tsx @types/pg @types/nodemailer --fetch-retries=0`                                                 | Успешно; Vitest добавлен впервые, существующие major-версии не обновлялись                                                 |
| `npm run setup:local`                                                                                                                         | Созданы/дополнены игнорируемые локальные настройки, секреты не выводились                                                  |
| `docker desktop start`                                                                                                                        | Docker Engine запущен после первоначальной ошибки недоступности daemon                                                     |
| `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml up -d db test-db mailpit`                                        | Локальная рабочая БД, отдельная тестовая БД и Mailpit запущены                                                             |
| `npx prisma format`                                                                                                                           | Схема отформатирована                                                                                                      |
| `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script --output prisma/migrations/202611020001_phase2/migration.sql` | Создан SQL миграции; CHECK и стартовые политики добавлены явно                                                             |
| `npm run db:generate`                                                                                                                         | Prisma Client успешно сгенерирован                                                                                         |
| `npm run db:migrate`                                                                                                                          | Миграция успешно применена к локальной рабочей базе                                                                        |
| `npx prisma migrate status`                                                                                                                   | Database schema is up to date                                                                                              |
| `npm run typecheck`                                                                                                                           | После исправления сужения типа token/password — код 0                                                                      |
| `npm run lint`                                                                                                                                | После удаления одного неиспользуемого импорта — код 0                                                                      |
| `npm run build`                                                                                                                               | Код 0; статические страницы и динамические account/role/API маршруты собраны                                               |
| `npm test`                                                                                                                                    | **19/19 passed** на настоящем PostgreSQL; миграция применена к чистой synyp_test, повторный запуск — No pending migrations |
| `npm run test:smoke`                                                                                                                          | Код 0: главная/404 и серверный HTML                                                                                        |
| `npm run test:http`                                                                                                                           | Код 0: настоящий Next.js HTTP, регистрация, почта, подтверждение, вход, профиль, 403 для ADMIN, выход                      |
| `npm run mail:send`                                                                                                                           | Код 0: команда очереди работает; после HTTP-проверки 0 ожидающих писем                                                     |
| `npm run retention:cleanup`                                                                                                                   | Код 0: очистка истёкших технических записей, пользовательские аккаунты не удаляются                                        |
| `npm audit --omit=dev`                                                                                                                        | Код 0: 0 известных runtime-уязвимостей                                                                                     |
| `npm audit --json`                                                                                                                            | Код 1: прежние 17 moderate в dev-цепочке minimatch/ESLint; high/critical — 0                                               |
| `git diff --check`                                                                                                                            | Нет ошибок пробелов; стандартные предупреждения Git LF/CRLF не являются ошибками проверки                                  |

CLI smoke сначала выявил отсутствие ESM-режима для top-level await: исправлено через `type: module`. В sandbox tsx также получил ошибку `uv_os_get_passwd`; разрешённый локальный запуск прошёл. Эти неудачные попытки не считались успешными тестами.

Docker дополнительно проверен командами:

- `docker compose --env-file .env.docker build app` — первая сборка завершилась, но Prisma предупредил об отсутствии OpenSSL. Добавлены OpenSSL/CA-сертификаты; bind mounts исправлены, чтобы не скрывать сгенерированный клиент.
- `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml up --build -d app` — исправленная сборка и запуск успешны, Prisma Client сгенерирован без предупреждения OpenSSL.
- `docker compose --env-file .env.docker exec -T app npm run db:migrate` — код 0, No pending migrations.
- `docker compose --env-file .env.docker exec -T app npx tsx scripts/mail.ts` — код 0.
- `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml ps` — app, db, test-db и mailpit healthy.
- `npm run test:smoke` через Docker — код 0.
- `npm run test:http` через Docker — код 0, включая регистрацию и реальные серверные проверки ролей.
- `npm run format:check` — код 0.

Версии ранее установленных основных пакетов сохранены: Next.js 16.4.3, React 19.3.1, ESLint 9.39.5, TypeScript 5.9.3. Предложенное Prisma обновление до 8 RC не выполнялось.

После проверок локальный Node dev остановлен; контейнеры остановлены через `docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml stop`. Постоянный том рабочей БД сохранён. HTTP-smoke оставляет синтетические аккаунты `http-…@example.test`; они не являются реальными пользователями. Изменения этапа 2 оставлены в рабочем дереве для проверки; отдельный коммит этапа 1 уже создан.

## Что проверяют 19 интеграционных тестов

Argon2id и согласия; преподаватель и имя; запрет ADMIN/детских полей/неотмеченного согласия; дубли и нормализация email; запрет входа до подтверждения; одноразовые/истёкшие/поддельные токены; конкурентное погашение; повторная отправка; одинаковые ответы для отсутствующего аккаунта; сброс пароля и отзыв сессий; logout/expiry; родитель/преподаватель/ADMIN и bootstrap; профиль и чужие поля; блокировка аккаунта; Origin/content-type/body size; лимит входа; конкурентный limiter; локальная почта и запрет внешнего SMTP; уникальная постоянная комиссионная связь.

Тесты не используют подменённую БД или mock-сессии. Браузерный Playwright E2E-набор и визуальная проверка всех новых форм не выполнялись: сквозной сценарий выполнен по настоящему HTTP, а ручные шаги описаны в PHASE_2.md. Утверждения об интерактивной проверке браузером к этому этапу не относятся.

## Файлы

Новые:

```text
prisma.config.ts
prisma/schema.prisma
prisma/migrations/migration_lock.toml
prisma/migrations/202611020001_phase2/migration.sql
compose.local.yaml
vitest.config.ts
tests/auth.test.ts
scripts/setup-local.mjs
scripts/test-db.mjs
scripts/http-auth-smoke.ts
scripts/mail.ts
scripts/bootstrap-admin.ts
scripts/retention.ts
scripts/retention-policy.ts
src/lib/db.ts
src/modules/auth/{bootstrap,engine,errors,http,page-user,password,rate-limit,service,settings,validation}.ts
src/modules/users/service.ts
src/modules/notifications/outbox.ts
src/components/{auth-form,account-form,role-page}.tsx
src/app/(auth)/layout.tsx
src/app/(auth)/{register,login,forgot-password,resend-verification,verify-email,reset-password}/page.tsx
src/app/{account,parent,teacher,admin,privacy,terms}/page.tsx
src/app/forbidden.tsx
src/app/api/auth/[action]/route.ts
docs/PHASE_2.md
docs/PHASE_2_REPORT.md
```

Изменены: package.json/package-lock.json, Dockerfile, compose.yaml, next.config.ts, eslint.config.mjs, .dockerignore, .gitignore, .prettierignore, шаблоны .env, главная страница и ru.ts, README.md, SECURITY_AND_PRIVACY.md, docs/ARCHITECTURE.md, README модулей auth/users/notifications. Локальные .env.local/.env.docker и src/generated не коммитятся.

## Ограничения

TOTP MFA, исполнение удаления/анонимизации и утверждённые сроки хранения остаются блокерами публичного запуска. Действует только локальная почта; для доставки требуется команда mail:send. Таблица MFA и политика сроков не выдаются за завершённую безопасность/правовую проверку. Доступ к БД в разработке привилегированный; минимальные production-права и runtime Docker-образ — этап 9. Существующие 17 moderate — принятый технический долг, без force и несовместимых обновлений.

Следующий этап — публичный каталог, фильтры, карточки, публичные профили и SEO. Только после отдельного разрешения пользователя.

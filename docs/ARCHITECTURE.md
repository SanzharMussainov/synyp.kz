# Архитектура Synyp

> Актуально на 7 ноября 2026 года для ветки `claude/handoff-stabilization`, которая содержит `feature/teacher-avatars-reviews`. Фактическая схема — `prisma/schema.prisma` и `prisma/migrations`. Первоначальный проект этапа 1 сохранён без изменений в [ARCHITECTURE_PHASE_1_DESIGN.md](ARCHITECTURE_PHASE_1_DESIGN.md).

Synyp — модульный монолит на Next.js и PostgreSQL. Комиссия считается чистыми функциями над целыми тиынами, а неизменяемость финансовой истории дополнительно обеспечивают триггеры и права PostgreSQL.

## Стек

| Слой             | Технологии                                                                  |
| ---------------- | --------------------------------------------------------------------------- |
| Веб              | Next.js 16.4.3 (App Router), React 19.3, TypeScript, Tailwind CSS 4         |
| Данные           | Prisma 7.10 с `@prisma/adapter-pg` и `pg` 8, PostgreSQL 17                  |
| Авторизация      | Better Auth 1.7, Argon2id, TOTP MFA администратора с проверкой в PostgreSQL |
| Проверка и файлы | Zod 4, sharp 0.35                                                           |
| Почта            | Nodemailer, зашифрованная очередь `OutboxMessage`; локально Mailpit         |
| Тесты            | Vitest (интеграционные, на настоящем PostgreSQL), Playwright (Chromium)     |

## Поток запроса

Страницы и Route Handlers (`src/app`, `src/app/api/*`) вызывают доменные сервисы `src/modules/<домен>`. Сервисы работают через Prisma Client (`src/generated/prisma`, не хранится в Git) с PostgreSQL.

- Zod проверяет входные данные на границе. Роль, владение объектом и состояние проверяются внутри сервиса.
- Клиент не задаёт роль, владельца, статус оплаты или сумму комиссии.
- Публичные DTO отделены от приватных моделей; контакты не попадают в публичный HTML, RSC, metadata и API.
- Каждое новое соединение пула проверяет, что приложение работает под ограниченной ролью `synyp_runtime` (`src/lib/runtime-role.ts`). Иначе запрос отклоняется.

## Модули

| Модуль                        | Ответственность                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `auth`                        | Регистрация, вход, подтверждение email, сброс пароля, сессии, ограничение частоты, TOTP MFA |
| `catalog`                     | Публичный каталог, фильтры, SEO, sitemap; общий SQL-фрагмент `publicCte()`                  |
| `teaching`                    | Кабинет преподавателя, группы и редакции, расписание, поиск контактов в текстах             |
| `applications`                | Заявки, зачисления, отмена и завершение участия, фиксация условий связи                     |
| `admin`                       | Модерация, справочники, пользователи, блокировки, запросы удаления                          |
| `finance`                     | Занятия и декларации, проверка, расчёт комиссии, ведомости, переводы, кредит                |
| `reviews`, `teacher-profiles` | Отзывы, ответы, жалобы, напоминания; загрузка, хранение и выдача фотографий                 |
| `notifications`               | Зашифрованная очередь писем                                                                 |
| `users`                       | Профиль и репетиция удаления (обезличивания) родителя                                       |

## Модель данных

| Группа                  | Модели                                                                                                                                                                                                                                                                                                                                                                                      | Назначение                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Аккаунты и безопасность | `User`, `Session`, `Account`, `Verification`, `ActionToken`, `ConsentRecord`, `AccountDeletionRequest`, `RetentionPolicy`, `RateLimitBucket`, `AdminMfaCredential`, `AuditEvent`, `OutboxMessage`                                                                                                                                                                                           | Одна роль на аккаунт (`PARENT`, `TEACHER`, `ADMIN`); `Session.mfaVerifiedAt` отмечает пройденную MFA; секрет TOTP и хеши резервных кодов хранятся зашифрованными                                                      |
| Каталог                 | `TeacherProfile`, `TeacherProfileRevision`, `Group`, `GroupRevision`, `GroupSchedule`, `Category`, `Subject`, `City`, `EducationLevel`, `ExamType`                                                                                                                                                                                                                                          | Публичны только одобренные редакции. `GroupRevision` хранит месячную цену и цену одного занятия (`lessonPriceTiyn`)                                                                                                   |
| Участие                 | `Application`, `Enrollment`, `EnrollmentEvent`, `ParentGroupRelationship`                                                                                                                                                                                                                                                                                                                   | Связь уникальна по паре родитель–группа и хранит тариф, условия комиссии и `weekStart`; у связи много периодов участия, активен максимум один                                                                         |
| Финансы                 | `CommissionPolicy`, `CommissionLesson`, `TuitionEvent`, `TuitionReview`, `FinanceRequest`, `FinanceStatement`, `FinanceLine`, `FinanceLineSource`, `FinanceStatementAction`, `FinanceCompensation`, `FinanceTransfer`, `FinanceTransferDecision`, `FinanceReceipt`, `FinanceCredit`, `FinanceCreditReversal`, `FinanceAllocation`, `CommissionWeekRevision`, `CommissionWeekRevisionSource` | Занятия, декларации оплат и возвратов и их проверка, ведомости и строки с тарифом, переводы, банковские поступления, кредит и его распределение. `CommissionPolicy` — условия только для `LEGACY_THREE_MONTH_PERCENT` |
| Отзывы и фотографии     | `TeacherContribution` (`AVATAR`, `REVIEW`, `REPLY`), `ContributionComplaint`, `ReviewReminder`, `LessonConcern`                                                                                                                                                                                                                                                                             | Редакции с модерацией (`PENDING`, `APPROVED`, `REJECTED`, `RETIRED`), жалобы, однократные напоминания, сообщения о несостоявшемся занятии                                                                             |

Деньги — `BIGINT` в тиынах (`bigint` в TypeScript, строки в JSON). Моменты времени — `timestamptz` UTC; даты занятий — местные календарные даты в часовом поясе связи.

## Расчёт комиссии

Функция `calculation()` в `src/modules/finance/service.ts` строит цели по всем связям преподавателя:

1. Связи с тарифом `LEGACY_THREE_MONTH_PERCENT` считает `calculate()` из `calculation.ts`: процент от нетто месяца для первых подходящих месяцев.
2. Связи с тарифом `ONE_WEEK_LESSON_VALUE` считает `weeklyLessonTarget()` из `weekly-calculation.ts`: одобренные оплаты минус возвраты по проведённым занятиям семи дат от действующего начала недели. Действующее начало — последнее одобренное `CommissionWeekRevision`, иначе `weekStart`, иначе (до первой ведомости) самое раннее проведённое занятие с подтверждённой оплатой. Цель появляется только после окончания недели в часовом поясе связи. У недельной строки `serviceMonth` равен месяцу действующего начала, `rateBps` — 0.
3. Из цели вычитается уже выставленное с учётом компенсаций: для старого тарифа — по паре `relationshipId` + `serviceMonth`, для недельного — по всей связи. Ненулевые разницы становятся строками новой ведомости.

Первая выпущенная недельная строка записывает `weekStart`, после этого он не меняется. Более раннее занятие, подтверждённое позже, становится делом на пересмотр (`anchorReviews`) с ключом решения. Команда `week-revision` (только администратор с MFA) записывает решение. Подробности — [WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md](WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md).

Выпуск (`issue`) требует проверки всех деклараций преподавателя, создаёт одну ведомость на месяц выставления (месяцы строго растут), при отрицательной сумме создаёт кредит и распределяет кредиты по долгу (`settle`).

## Конкурентность и неизменяемость

- Принятие заявки блокирует строку `Group` (`FOR UPDATE`) и заново проверяет владельца, публикацию, состояние заявки и вместимость с внешними местами.
- Частичные уникальные индексы защищают от двух активных заявок и зачислений; SQL CHECK — вместимость и внешние места.
- Финансовые команды выполняются в транзакции с advisory-блокировками по пользователю и по преподавателю; чтение финансовой страницы — в `RepeatableRead`. Декларация блокирует связь (`FOR UPDATE`). Идемпотентность — `FinanceRequest` (пользователь, ключ запроса и отпечаток содержимого).
- Триггеры PostgreSQL: `synyp_finance_immutable`, `synyp_finance_seal`, `synyp_statement_total`, `synyp_finance_line_owner`, `synyp_tuition_reference`, `synyp_credit_allocation`, `synyp_finance_source_guard`, `synyp_week_terms_guard` (условия связи и `weekStart`), `synyp_week_lesson_guard` (дата занятия в пределах участия), `synyp_contribution_guard` (содержимое и переходы модерации отзывов), `synyp_week_revision_guard` и `synyp_week_revision_source_guard` (порядок, исходная неделя, администратор и источники пересмотра). Решения о пересмотре записывает только `synyp_record_week_revision()` (`SECURITY DEFINER`, закреплённый `search_path`): она пересчитывает дату, суммы и источники из журнала под блокировкой связи. Прочие финансовые записи runtime вставляет напрямую — ограничения описаны в [FINANCIAL_SQL_HARDENING_REPORT.md](FINANCIAL_SQL_HARDENING_REPORT.md).
- Внешние ключи финансовых записей — `RESTRICT`, без каскадного удаления пользователей и групп.
- Публичные запросы используют только указатель на одобренную редакцию. Приватные ответы не кешируются.

## Роли PostgreSQL

| Роль             | Вход | Назначение                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `synyp_owner`    | нет  | Владелец схемы `public` и всех объектов                                                                                                                                                                                                                                                                                                                                                                             |
| `synyp_migrator` | да   | Член `synyp_owner`, по умолчанию работает от его имени. Выполняет `prisma migrate deploy` и затем `ops/postgres/runtime-grants.sql`                                                                                                                                                                                                                                                                                 |
| `synyp_runtime`  | да   | Приложение. Только явные права из `runtime-grants.sql`, в том числе чтение `migration_name`, `finished_at` и `rolled_back_at` из `_prisma_migrations` для проверки готовности. При каждом подключении проверяется: нет SUPERUSER, CREATEDB, CREATEROLE, REPLICATION, BYPASSRLS, INHERIT и членства в ролях, нет CREATE, нет своих таблиц, нет TRUNCATE, TRIGGER, UPDATE и DELETE для таблиц `Finance*` и `Tuition*` |
| `synyp_backup`   | да   | Только чтение для резервного копирования (`ops/postgres/backup-reader.sql`)                                                                                                                                                                                                                                                                                                                                         |
| DBA `toptap_dev` | да   | Суперпользователь локального контейнера; приложение и тесты его не используют                                                                                                                                                                                                                                                                                                                                       |

Новая база создаётся по `ops/postgres/new-database-roles.sql`, существующая переводится по `ops/postgres/adopt-existing.sql`. После каждой миграции нужно заново применять `runtime-grants.sql`.

## Аутентификация и MFA

- Better Auth с HTTP-only cookies, подтверждением email, одноразовыми хешированными токенами, отзывом сессий и ограничением частоты.
- Для `ADMIN` обязательна TOTP MFA. С миграции 16 секрет и хеши 10 резервных кодов хранятся в `synyp_admin.mfa_factor`, недоступной роли приложения. Настраивает оператор (`npm run admin:operator -- enroll-mfa`). Код проверяет `synyp_admin.verify_mfa()` — только она выставляет `Session.mfaVerifiedAt`. `verifiedAdminSession()` пропускает в административные страницы и команды только сессию с `mfaVerifiedAt`.
- Роль `ADMIN`, учётные данные и личность администратора меняет только оператор: триггеры `admin_user_guard`, `admin_account_guard`, `admin_session_guard`, права по столбцам. Подробности — [ADMIN_PRIVILEGE_HARDENING_REPORT.md](ADMIN_PRIVILEGE_HARDENING_REPORT.md).
- Решения по декларациям (миграция 18): панель только запрашивает решение (`synyp_admin.request_review`, снимок и его SHA-256 считает база). Подтверждает доверенный инструмент `scripts/finance-admin.ts` под ролью `synyp_finance_admin`: свежий шаг TOTP администратора и совпадение показанного, сохранённого и пересчитанного снимка (`synyp_admin.confirm_reviews`). Runtime не пишет `TuitionReview` и `REVERSAL`.
- Банковские поступления (миграция 21): панель запрашивает решение по переводу (`synyp_admin.request_transfer_review`), подтверждает `finance:admin -- transfers` (`synyp_admin.confirm_transfers`: поступление, кредит, решение, зачёт). Зачёт кредитов — единственная функция `synyp_admin.settle_credits()`; runtime не пишет `FinanceReceipt`, `FinanceTransferDecision`, `FinanceAllocation`.
- Отмена ведомости и закрытие спора (миграция 22): панель запрашивает действие (`synyp_admin.request_statement_action`), подтверждает `finance:admin -- actions` (`synyp_admin.confirm_statement_actions`). Runtime пишет только `DISPUTE`; `FinanceCompensation` и `FinanceCreditReversal` для него только на чтение.
- Пересмотр первой недели (миграция 23): панель запрашивает решение (`synyp_admin.request_week_revision`), подтверждает `finance:admin -- revisions` (`synyp_admin.confirm_week_revisions`, которая вызывает `synyp_record_week_revision()`). Runtime эту функцию вызвать не может.
- Выпуск ведомости (миграция 24): панель запрашивает выпуск (`synyp_admin.request_statement_issue`); `finance:admin -- issue` считает строки общей функцией `calculation()` под ролью `synyp_finance_admin` (чтение журнала комиссий), база сверяет каждую строку со своим расчётом (`prepare_statement_issue`) и записывает ведомость, строки, источники, начало недели, кредит и зачёт после TOTP (`confirm_statement_issues`). Runtime не имеет INSERT на ведомости, строки, источники и кредиты и не пишет `weekStart`.
- Один код на все виды решений (миграция 25): `finance:admin -- all` → `synyp_admin.confirm_all()` тратит один шаг TOTP и вызывает функции подтверждения каждого вида в одной транзакции; пакет хранится в `synyp_admin.combined_batch`.
- Публичного сброса MFA нет. Изменяющие запросы проверяют Origin.

## Фотографии и отзывы

- Файлы фотографий хранятся вне БД и каталога приложения в `SYNYP_AVATAR_ROOT`. Вне production по умолчанию используется `%USERPROFILE%\.synyp\avatars`; в production путь обязателен.
- Подкаталоги `pending` и `approved` должны быть на одном томе: публикация создаёт жёсткую ссылку, затем транзакция меняет статус. После записи вызывается `fsync`.
- Запись держит общую advisory-блокировку, очистка — исключительную.
- `/api/avatars/[id]` при каждом запросе проверяет статус: ожидающее фото видят только владелец и администратор с MFA, ответы не кешируются.
- Хранится одно фото 384 px. Значки (каталог, страницы группы и преподавателя, меню аккаунта) берут `?size=128` — уменьшенную копию: её делает `avatarThumbnail()` (`src/modules/teacher-profiles/avatar-image.ts`) после тех же проверок доступа и держит в памяти процесса (до 1000 копий, на диск не пишет). Других размеров нет (404); если уменьшение занято или не удалось, отдаётся исходный файл.
- Отзывы и рейтинг выводятся на сервере только из одобренных версий. Страницы отзывов закрыты от индексации.

## Почта

Письма шифруются `MAIL_ENCRYPTION_KEY` и ждут в `OutboxMessage`. Локально их отправляет `npm run mail:send` в Mailpit. В production предусмотрен вызов `/api/internal/mail` с `MAIL_WORKER_SECRET` по таймеру systemd, внешний SMTP пока не подключён и не разрешён.

## Окружения

| Окружение                 | Состав                                                                                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Локальная разработка      | Docker-проект `toptap-dev` (`compose.yaml` + `compose.local.yaml`): `db` (`toptap_dev`, том `toptap-dev_postgres_data`, `127.0.0.1:5433`), `test-db` (`synyp_test`, tmpfs, `127.0.0.1:5434`), `mailpit`, dev-сервис `app`              |
| Локальное приложение      | Закреплённая сборка `3306793` из `%LOCALAPPDATA%\Synyp\releases`, `127.0.0.1:3001`, запуск `npm run local:start`                                                                                                                       |
| Тесты                     | `synyp_test` на 5434, приложение E2E на `127.0.0.1:3003`, синтетические пользователи, Mailpit                                                                                                                                          |
| Production (не развёрнут) | `Dockerfile.production` (runtime на scratch, UID 1000, без npm и shell; отдельный образ мигратора), `compose.production.yaml` (PostgreSQL, приложение, Caddy, профили мигратора и резервного копирования), `ops/systemd`, `ops/backup` |

Готовность (`/api/health`) сверяет применённые миграции из `_prisma_migrations` со списком `src/lib/schema-manifest.ts` по именам и состоянию: обязательные миграции завершены и не откачены, незавершённых нет, неизвестных этой версии нет. При несовпадении — 503 и `ready: false` без подробностей; миграции не применяются. Та же проверка выполняется перед `npm run dev` и `npm run start` и в `npm run db:schema-check`.

Production-конфигурация (с 13 ноября 2026 года): том `avatars` с `SYNYP_AVATAR_ROOT=/data/avatars`; резервная копия архивирует PostgreSQL и фото одной согласованной парой (`ops/backup/create.sh`, `restore-avatars.sh`); CSP с nonce в `src/proxy.ts`; ротация журналов; мониторинг `ops/monitor/check.sh` по таймеру systemd; образы из коммита (`npm run release:images`) — [FINANCE_ADMIN_SINGLE_CODE.md](FINANCE_ADMIN_SINGLE_CODE.md). Безопасные локальные команды — [SAFE_LOCAL_COMMANDS.md](SAFE_LOCAL_COMMANDS.md).

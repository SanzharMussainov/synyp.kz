# Текущее состояние Synyp

14 ноября 2026 года (Claude Code). Проверка ветки `claude/design-soft-light` на Windows (`npm run test:all`, коммит `398d40b`): typecheck, lint, build — PASS; Vitest 271 PASS, 10 SKIP (`HISTORY-01` проходит на PostgreSQL 17); E2E остановился на `M01 responsive 360px` — в шапке гостя «Войти» и «Регистрация» не помещались (ширина 374 px при экране 360 px), остальные 23 сценария не запускались. Исправление: на экранах уже 420 px в шапке остаётся «Войти», «Регистрация» — в меню; отступы шапки на телефоне уменьшены (`src/components/navigation/site-header.tsx`). Проверено в Chrome по HTML собранного приложения на синтетической `synyp_test`: 15 страниц (гость, преподаватель, родитель) при ширине 320, 360, 390, 768 и 1440 px — горизонтальной прокрутки нет; без исправления та же проверка воспроизводит ошибку. После исправления (коммит `d80ce8c`, пересборка `npm run build`) E2E на Windows: 47/47 PASS.

13 ноября 2026 года, вечер (Claude Code). Дизайн-система «C · Мягкий свет» применена ко всем страницам: токены и шрифт в `src/app/globals.css`, Nunito хранится в `public/fonts/nunito` (CSP `font-src 'self'` не менялся, внешних источников нет), тона предметов — `src/components/ui/tone.tsx`. Только оформление: тексты, маршруты, API, схема и миграции не менялись. Ветка `claude/design-soft-light` от `claude/main-db-migration`, не отправлена и не слита. Проверки в Linux-окружении Claude на изолированной `synyp_test` (PostgreSQL 16, миграции применены заменой `prisma migrate deploy`, так как schema engine не загружается): typecheck, lint, build — PASS; Vitest 268 PASS, 3 FAIL, 10 SKIP — те же 3 падают на исходном коммите `749e2f9` в этом окружении (2 требуют Mailpit, `HISTORY-01` в `tests/finance.test.ts`). E2E не запускался (нет Mailpit и Docker): нужен `npm run test:all` на Windows. `toptap_dev` не использовалась.

13 ноября 2026 года, день (Claude Code). Перенос `toptap_dev` разрешён владельцем (включая `pgcrypto`). Подготовлены `npm run db:migrate-main`, `npm run local:release` и переключение `local:start` на релиз коммита; проверены на синтетической базе (10 → 25, данные и прежние пароли без изменений). Выполняет владелец по [MAIN_DB_MIGRATION_RUNBOOK.md](MAIN_DB_MIGRATION_RUNBOOK.md), раздел 4. Ветка `claude/main-db-migration`.

13 ноября 2026 года (Claude Code). Подготовка к релизу по четырём направлениям: `main` перемотана на `9141ed0`; один код TOTP на все решения (миграция 25); репетиция переноса `toptap_dev` на копии; фото, CSP, мониторинг и образы для production — [FINANCE_ADMIN_SINGLE_CODE.md](FINANCE_ADMIN_SINGLE_CODE.md), [MAIN_DB_MIGRATION_RUNBOOK.md](MAIN_DB_MIGRATION_RUNBOOK.md). Windows на `bc32547`: 271 PASS, 47/47 E2E; репетиция переноса `toptap_dev` на копии — PASS (10 → 25, данные без изменений, администраторов в базе 0).

13 ноября 2026 года (Claude Code). Этап 2e — выпуск ведомости только на доверенном пути (вариант 1, согласован владельцем): [FINANCE_STATEMENT_ISSUE_BOUNDARY.md](FINANCE_STATEMENT_ISSUE_BOUNDARY.md). Административные финансовые операции этапа 2 закрыты. Полный `npm run test:all` на Windows на `88da7b4`: 267 PASS, 46/46 E2E (покрывает этапы 2d и 2e).

13 ноября 2026 года (Claude Code). Этап 2d — пересмотр первой недели только на доверенном пути; план выпуска ведомости ждёт согласования: [FINANCE_WEEK_REVISION_BOUNDARY.md](FINANCE_WEEK_REVISION_BOUNDARY.md). Перед этим полный `npm run test:all` на Windows на `c73f1f9`: 258 PASS, 46/46 E2E.

13 ноября 2026 года (Claude Code). Этап 2c — отмена ведомости и закрытие спора только на доверенном пути: [FINANCE_STATEMENT_ACTION_BOUNDARY.md](FINANCE_STATEMENT_ACTION_BOUNDARY.md). Перед этим полный `npm run test:all` на Windows на `6345d18`: 254 PASS, 46/46 E2E.

13 ноября 2026 года (Claude Code). Этап 2b — банковские поступления только на доверенном пути, зачёт кредитов в базе: [FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md](FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md). Перед этим полный `npm run test:all` на Windows на `398cc17`: 248 PASS, 46/46 E2E.

12 ноября 2026 года. Завершены навигация, Unicode-регистрация, выбор предметов/уровней и экзаменационных разделов, телефон и постоянные уведомления — [SYNYP_NAVIGATION_AND_GROUP_UX_REPORT.md](SYNYP_NAVIGATION_AND_GROUP_UX_REPORT.md). Ветка codex/navigation-registration-group-ux, миграция 20 только в synyp_test. Typecheck/lint/build PASS, 248 тестов PASS (10 диагностик SKIP), 46/46 E2E PASS, настоящий Prisma schema-compat PASS. Основная БД не изменялась.

12 ноября 2026 года. Завершены UX-улучшения маркетплейса A/B/C; миграция 19 испытана на synyp_test, Vitest 233 PASS + целевые 13 PASS, E2E 42/42 PASS — [SYNYP_UX_MARKETPLACE_IMPROVEMENTS.md](SYNYP_UX_MARKETPLACE_IMPROVEMENTS.md).

11 ноября 2026 года. Независимая Windows-проверка границы решений деклараций — [CODEX_FINANCE_BOUNDARY_VERIFICATION.md](CODEX_FINANCE_BOUNDARY_VERIFICATION.md). Vitest 223 PASS, 10 SKIP; повторный E2E 42 PASS. Preview на synyp_test с 18 миграциями. Основная БД не использовалась.

11 ноября 2026 года, день (Claude Code). Этап 2a — решения по декларациям только на доверенном пути: [FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md](FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md).

11 ноября 2026 года. Проверка административных ролей на Windows и запуск тестового preview — [результаты регрессии](CODEX_ADMIN_PREVIEW_VERIFICATION.md).

> Обновлено 9 ноября 2026 года, ночь (Claude Code). Этап 1 — защита ролей и MFA: [ADMIN_PRIVILEGE_HARDENING_REPORT.md](ADMIN_PRIVILEGE_HARDENING_REPORT.md). Архитектура финансовых полномочий — [FINANCIAL_SECURITY_ARCHITECTURE_REVIEW.md](FINANCIAL_SECURITY_ARCHITECTURE_REVIEW.md). Защита пересмотров от прямого SQL — [FINANCIAL_SQL_HARDENING_REPORT.md](FINANCIAL_SQL_HARDENING_REPORT.md). Финансовый аудит — [CODEX_REVIEW_CLAUDE_WEEK_CORRECTION.md](CODEX_REVIEW_CLAUDE_WEEK_CORRECTION.md). Обновляйте этот файл в конце каждой задачи. Подробности последней передачи — [CLAUDE_HANDOFF_STABILIZATION.md](CLAUDE_HANDOFF_STABILIZATION.md).

Production не развёрнут и не разрешён. Основная локальная БД `toptap_dev` с 13 ноября 2026 года на 25 миграциях (перенос по разрешению владельца, резервная копия `5cfd7875…`); на 3001 работает релиз коммита `b5dd39b` (перезапуск: `npm run local:stop`, `npm run local:start`); администратор (учётная запись владельца) назначен оператором, второй фактор настроен. При проверке 9 ноября её контейнер был остановлен, хеш тома совпал с проверенной копией 6 ноября. Отзывы и фотографии преподавателей реализованы в ветках, но к `toptap_dev` не применены.

## Ветки

| Ветка                                    | Вершина                 | Содержимое                                                                                                                                                                  | Проверки                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude/finance-admin-boundary`          | последний коммит ветки  | `codex/verify-admin-preview` + миграция 18: панель запрашивает решения по декларациям, подтверждает `npm run finance:admin` (`synyp_finance_admin`, TOTP, снимок)           | 219/221 в Linux-окружении (2 — Mailpit); Docker, E2E и настоящий Prisma не запускались. Отчёт — [FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md](FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md)                                                                        |
| `claude/admin-privilege-hardening`       | последний коммит ветки  | `claude/financial-security-architecture` + миграции 16–17: роли и MFA вне досягаемости runtime, MFA в PostgreSQL, операторский механизм, строгая сверка истории пересмотров | 212/214 в Linux-окружении (2 — Mailpit); E2E, Docker и настоящий Prisma не запускались. Отчёт — [ADMIN_PRIVILEGE_HARDENING_REPORT.md](ADMIN_PRIVILEGE_HARDENING_REPORT.md)                                                                                  |
| `claude/financial-security-architecture` | последний коммит ветки  | `codex/financial-security-review` + стабильный порядок строк ведомостей, проба повышения роли, архитектурный аудит                                                          | 199/201 в Linux-окружении (2 — Mailpit); 9 диагностических проб подтверждают подделки. Отчёт — [FINANCIAL_SECURITY_ARCHITECTURE_REVIEW.md](FINANCIAL_SECURITY_ARCHITECTURE_REVIEW.md)                                                                       |
| `codex/financial-security-review`        | `19c96ac`               | `claude/secure-week-revisions` + пробы Codex (`HISTORICAL-PROBE`, `TRUST-PROBE`), закоммичены по решению владельца                                                          | Журналы Codex — `.docker-local/security-*.log`                                                                                                                                                                                                              |
| `claude/secure-week-revisions`           | последний коммит ветки  | `codex/review-claude-week-anchor` + миграция 15: решения о пересмотре только через пересчитывающую функцию, у runtime отозван INSERT                                        | 198/200 в Linux-окружении (2 — Mailpit); E2E, Docker и настоящий Prisma не запускались. Пробы: подделка пересмотра отклонена, 6 других прямых подделок журнала подтверждены. Отчёт — [FINANCIAL_SQL_HARDENING_REPORT.md](FINANCIAL_SQL_HARDENING_REPORT.md) |
| `codex/review-claude-week-anchor`        | `85c328a` (код и тесты) | Независимый аудит, сумма следующей строки в предварительном расчёте, защита от устаревшей суммы, пересмотр №2 в FIN02, проверка фактического SQL-обхода                     | 193/193 тестов, 42/42 E2E на Linux runtime и реальное восстановление. Подробные результаты — [отчёт Codex](CODEX_REVIEW_CLAUDE_WEEK_CORRECTION.md). Прямой INSERT от synyp_runtime позволил получить некорректную финансовую строку.                        |
| `claude/week-anchor-correction`          | последний коммит ветки  | `claude/week-anchor-fix` + пересмотр первой недели администратором после выпуска, миграция 14                                                                               | 189 из 191 теста в Linux-окружении; E2E, Docker и настоящий Prisma не запускались. Отчёт — [WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md](WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md)                                                                             |
| `claude/week-anchor-fix`                 | `47a8d04`               | `claude/schema-safety-week-anchor` + исправление первой недели (C + B), реальная проверка 10/13 миграций                                                                    | 174 из 176 тестов в Linux-окружении; полный прогон на Windows с Docker не выполнялся. Отчёт — [WEEK_ANCHOR_FIX_AND_FULL_REGRESSION.md](WEEK_ANCHOR_FIX_AND_FULL_REGRESSION.md)                                                                              |
| `claude/schema-safety-week-anchor`       | последний коммит ветки  | `claude/handoff-stabilization` + проверка совместимости схемы, предохранители команд, тесты лазейки                                                                         | 171 из 173 тестов на изолированном PostgreSQL в Linux-окружении; 2 не прошли без Mailpit. Отчёт — [SCHEMA_SAFETY_AND_WEEK_ANCHOR_REPORT.md](SCHEMA_SAFETY_AND_WEEK_ANCHOR_REPORT.md)                                                                        |
| `claude/handoff-stabilization`           | последний коммит ветки  | `feature/teacher-avatars-reviews` + инфраструктура этапа 9 + незавершённая Linux-приёмка фотографий + документация                                                          | Тесты с БД не запускались; `tsc --noEmit` и `eslint` — код 0 (7 ноября, Linux-мост)                                                                                                                                                                         |
| `feature/teacher-avatars-reviews`        | `b5a68a0`               | Недельная комиссия + отзывы и фотографии (миграции 11–13)                                                                                                                   | 149/149 интеграционных и 41/41 E2E по логам 6 ноября 2026 года                                                                                                                                                                                              |
| `codex/one-week-lesson-commission`       | `bd6d67d`               | `main` + недельная комиссия (миграции 9–10) и стабилизация; релиз приложения — `44c9b81`                                                                                    | 105/105 и 39/39, в том числе на Linux-образе, по отчёту 6 ноября 2026 года                                                                                                                                                                                  |
| `main`                                   | `9141ed0`               | Этапы 1–8, роли PostgreSQL, MFA администратора                                                                                                                              | Впереди `origin/main` на 8 коммитов                                                                                                                                                                                                                         |
| `origin/main`                            | `b9d97cd`               | Этап 3                                                                                                                                                                      | Содержит раскрытый прежний пароль DBA в истории                                                                                                                                                                                                             |

История линейная: `main` → `codex/one-week-lesson-commission` → `feature/teacher-avatars-reviews` → `claude/handoff-stabilization` → `claude/schema-safety-week-anchor` → `claude/week-anchor-fix` → `claude/week-anchor-correction`. Ничего не слито и не отправлено. Порядок слияния требует решения владельца.

Коммиты `claude/handoff-stabilization` поверх `b5a68a0`:

| SHA       | Содержание                                                                       |
| --------- | -------------------------------------------------------------------------------- |
| `201d6b2` | Инфраструктура этапа 9 (была только в рабочем дереве с 5 ноября)                 |
| `08d7c89` | Незавершённая Linux-приёмка фотографий (была только в рабочем дереве с 6 ноября) |
| `a26a345` | Скрипт резервной копии `toptap_dev` перед переносом отзывов                      |
| `4c4b18f` | Анализ сдвига комиссионной недели                                                |
| `18e8bf3` | Безопасные команды и предупреждения в README                                     |
| `e98afbd` | Бизнес-правила, архитектура, пометки исторических документов                     |
| `c0fcfd1` | `AGENTS.md`, `CLAUDE.md` и этот файл                                             |
| далее     | Отчёт о передаче и обновление этого файла                                        |

## Базы данных и миграции

| Миграция                                              | Содержание                                                                                                 | `toptap_dev` | `synyp_test`                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------ | --------------------------- |
| `202611020001_phase2` … `202611040002_outbox_subject` | Этапы 2–8, 8 миграций                                                                                      | применены    | применены                   |
| `202611050001_weekly_lessons`                         | Тарифы, условия связи, `CommissionLesson`                                                                  | применена    | применена                   |
| `202611050002_weekly_protection`                      | Триггеры условий связи и дат занятий                                                                       | применена    | применена                   |
| `202611060001_teacher_contributions`                  | Отзывы, фотографии, жалобы                                                                                 | нет          | применена                   |
| `202611060002_contribution_integrity`                 | Целостность и переходы модерации                                                                           | нет          | применена                   |
| `202611060003_review_followup`                        | Напоминания, сообщения о несостоявшемся занятии                                                            | нет          | применена                   |
| `202611080001_week_revision`                          | Решения о пересмотре первой недели (ветка `claude/week-anchor-correction`)                                 | нет          | применена в Linux-окружении |
| `202611090001_secure_week_revision`                   | Функция `synyp_record_week_revision`, проверка существующих решений (ветка `claude/secure-week-revisions`) | нет          | применена в Linux-окружении |
| `202611090002_admin_privilege_hardening`              | Схемы `synyp_admin`, `synyp_crypto` (pgcrypto), MFA в БД, триггеры ролей и сессий                          | нет          | применена в Linux-окружении |
| `202611090003_week_revision_history_audit`            | Строгая сверка записанных решений о пересмотре                                                             | нет          | применена в Linux-окружении |
| `202611110001_declaration_review_boundary`            | Запросы и подтверждение решений по декларациям, запрет `REVERSAL` для runtime                              | нет          | применена в Linux-окружении |

- `toptap_dev`, снимок 6 ноября 2026 года перед резервной копией: 8 записей `User` при 7 `Account`, 12 групп, 0 заявок, зачислений, связей, занятий и финансовых строк, 0 записей `AdminMfaCredential`. Контейнер в тот момент был остановлен. Живое состояние из сессии Claude не проверялось.
- `synyp_test` находится в tmpfs: после остановки контейнера она пустая, тесты каждый раз применяют все миграции.
- Приложение на основной БД: релиз `44c9b81` из `%LOCALAPPDATA%\Synyp\releases`, `127.0.0.1:3001`, без автозапуска.
- Последняя резервная копия `toptap_dev`: 6 ноября 2026 года, `45d0dd03…dump.dpapi`, восстановление проверено. Расшифровка возможна только в профиле Windows владельца.

## Открытые задачи

- [x] Решение по раскрытому паролю в истории Git: история не переписывается (13 ноября 2026 года, решение владельца); значение заменено 5 ноября, в текущем дереве и новых коммитах не найдено.
- [x] Ревью веток и порядок слияния: `main` перемотана на `9141ed0` (13 ноября 2026 года, решение владельца); новые ветки идут линейно от неё.
- [x] Linux-приёмка фотографий пройдена в AVA01, включая перезапуск и восстановление PostgreSQL вместе с файлами. Тестовые тома сохранены.
- [x] Сдвиг первой недели до выпуска исправлен (C + B, `claude/week-anchor-fix`).
- [x] Пересмотр первой недели после выпуска реализован (`claude/week-anchor-correction`, миграция 14). Исходная реализация прошла 191/191 тестов и 42/42 Playwright на Windows с реальными Prisma и Mailpit. Подделка решения прямым SQL закрыта миграцией 15 (`claude/secure-week-revisions`). Перенос в `toptap_dev` требует отдельного разрешения.
- [ ] Закрыто: повышение до администратора, подделка MFA (этап 1), решения по декларациям (2a), банковские поступления и зачёты (2b), отмена ведомости и закрытие спора (2c), пересмотр недели (2d), выпуск ведомости и запись `weekStart` (2e, `claude/finance-statement-issue-boundary`). Из диагностических проб остаётся только `HISTORICAL-PROBE` (предпроверка миграции 15; случай ловит миграция 17). Оставшиеся риски — в [FINANCE_STATEMENT_ISSUE_BOUNDARY.md](FINANCE_STATEMENT_ISSUE_BOUNDARY.md), раздел 7.
- [x] Скрипт создания роли `synyp_finance_admin` для основной БД: `ops/postgres/finance-admin-role.sql` (без пароля), проверен репетицией на синтетической базе.
- [ ] Решение владельца: pgcrypto и схемы `synyp_admin`/`synyp_crypto` в `toptap_dev`; повторная настройка MFA администраторов оператором.
- [ ] Перенос отзывов и фотографий в `toptap_dev` — чек-лист в [CLAUDE_HANDOFF_STABILIZATION.md](CLAUDE_HANDOFF_STABILIZATION.md).
- [ ] Настроить MFA администратора в `toptap_dev`.
- [x] Том фотографий, `SYNYP_AVATAR_ROOT` и их резервирование в `compose.production.yaml` (13 ноября 2026 года).
- [ ] Выяснить происхождение восьмой записи `User` без `Account`.
- [x] `/api/health` проверяет миграции (ветка `claude/schema-safety-week-anchor`). Нужно разрешение применить новое право чтения `_prisma_migrations` в `toptap_dev` вместе с переносом схемы.
- [ ] `npm run format:check` падает на 21 файле (было до этой передачи).
- [ ] Предупреждение `pg` о параллельных `client.query` (перестанет работать в pg 9).
- [ ] Файлы миграций в рабочем дереве Windows содержат CR, в Git — LF; контрольные суммы Prisma зависят от источника файлов.

## Production-блокеры

Полный перечень — [FINAL_LAUNCH_BLOCKERS.md](FINAL_LAUNCH_BLOCKERS.md) и [PRODUCTION_READINESS_CHECKLIST.md](PRODUCTION_READINESS_CHECKLIST.md). Кратко:

- раскрытый прежний пароль в истории `origin/main`;
- VPS и хранение в Казахстане, DNS, TLS, firewall;
- раздельные production-секреты, персональные учётные записи администраторов, MFA с резервными кодами;
- резервное копирование вне VPS с проверенным восстановлением, вместе с фотографиями;
- SMTP с SPF, DKIM и DMARC;
- оферта, политика, согласия, сроки хранения и удаления;
- бухгалтерский и налоговый учёт комиссии;
- образы из закоммиченного SHA с отзывами, повторный аудит зависимостей.

## Документы

| Статус       | Документы                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Действующие  | [AGENTS.md](../AGENTS.md), [CLAUDE.md](../CLAUDE.md), [README.md](../README.md), [BUSINESS_RULES.md](../BUSINESS_RULES.md), [ARCHITECTURE.md](ARCHITECTURE.md), этот файл, [SAFE_LOCAL_COMMANDS.md](SAFE_LOCAL_COMMANDS.md), [WEEK_ANCHOR_ANALYSIS.md](WEEK_ANCHOR_ANALYSIS.md), [PRODUCTION_READINESS_CHECKLIST.md](PRODUCTION_READINESS_CHECKLIST.md)                                                                                                                                                                                                                                                                                                                                          |
| Справочные   | [FINAL_LAUNCH_BLOCKERS.md](FINAL_LAUNCH_BLOCKERS.md) (условия действуют, цифры устарели), [SECURITY_AND_PRIVACY.md](../SECURITY_AND_PRIVACY.md) (требования этапа 2), [CLAUDE_HANDOFF_STABILIZATION.md](CLAUDE_HANDOFF_STABILIZATION.md) (отчёт о передаче 7 ноября)                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Исторические | `IMPLEMENTATION_PLAN.md`, `ARCHITECTURE_PHASE_1_DESIGN.md`, `PHASE_1_REPORT.md`, `PHASE_2.md`, `PHASE_2_REPORT.md`, `PHASE_2_5_QA_REPORT.md`, `PHASE_3.md`, `PHASE_3_REPORT.md`, `PHASE_4.md`, `PHASE_4_REPORT.md`, `PHASE_5.md`, `PHASE_5_REPORT.md`, `PHASE_6_REPORT.md`, `PHASE_7_REPORT.md` и `PHASE_7_FINAL_VERIFICATION.md` (процентная модель), `PHASE_8_REPORT.md`, `PHASE_9_REPORT.md`, `POSTGRES_PASSWORD_ROTATION_REPORT.md`, `LOCAL_DATABASE_ROLE_MIGRATION_REPORT.md`, `ONE_WEEK_COMMISSION_MIGRATION_REPORT.md`, `FINAL_WEEKLY_COMMISSION_ACCEPTANCE.md`, `LOCAL_WEEKLY_COMMISSION_CUTOVER_REPORT.md`, `POST_CUTOVER_STABILIZATION_REPORT.md`, `TEACHER_AVATARS_REVIEWS_REPORT.md` |

Каждый исторический и справочный документ помечен строкой в начале файла.

### Навигация и создание групп — этап B (12 ноября)

Миграция 20 `202611120002_exam_components_and_suggestions` применена только к synyp_test: разделы экзаменов, явные связи с квалификациями, nullable-ссылка в редакции группы и модерируемые предложения уровней. Runtime grants новых нефинансовых таблиц добавлены; финансовые grants не менялись. Выбор предмета/уровня/экзамена — общий searchable combobox. Целевые PostgreSQL-тесты: 3 PASS (23 исключены фильтром), typecheck/lint PASS. Подтверждённая ошибка Prisma при чтении void advisory lock исправлена приведением к text. Полная регрессия, browser QA и этап C впереди. Основная БД не затронута.

### Этап C — телефон и сообщения

Общая libphonenumber-js/max проверяет страну и валидность на клиенте/сервере: ввод 7/8 без плюса разрешён только для KZ; явные международные номера сохраняют страну. Хранение E.164, форматирование по blur. Невалидные синтетические +700… в fixtures заменены на синтетические +770…. Уведомления преподавателя сохраняются в общем layout при remount редактора; серверный статус модерации виден после reload. Ошибки называют поля. Дополнительно устранена гонка одновременных предложений уровня (advisory lock). Целевые тесты 44/44 PASS, typecheck/lint PASS; полная регрессия и новые браузерные проверки выполняются на этапе D.

### Этап D — общая регрессия (завершён)

248 PASS + 10 SQL-диагностик SKIP, 46/46 E2E PASS. UX01–UX04, FIN01/FIN02, T04, REV01, AVA01 прошли. Подтверждены SSR-навигация всех ролей, fallback аватара, Unicode через Mailpit, SAT/IELTS, модерация уровня, сохранение уведомлений, KZ/E.164 и четыре ширины экрана. Уточнены селекторы тестов и порядок клавиатуры в сгруппированном списке. Prisma 10→20 и пустой migrate diff подтверждены. Сохраняются 8 moderate dev-chain предупреждений, известные финансовые SQL-риски и production-блокеры. Чужие skill-каталоги не включались в коммиты.

Preview после проверки: http://127.0.0.1:3000, synyp_runtime → synyp_test:5434, схема 20. Health/SSR 200; синтетические регистрация, Mailpit и вход PASS. Ревизия кода ea87245549e05dcd2ef72a7fe96f4f275831d1f5; детали запуска, коммитов и ограничений — в SYNYP_NAVIGATION_AND_GROUP_UX_REPORT.md.

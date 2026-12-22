<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Synyp — общие правила для AI-разработчиков

Правила обязательны для Claude Code и OpenAI Codex. Текущее состояние — [docs/STATUS.md](docs/STATUS.md), безопасные команды — [docs/SAFE_LOCAL_COMMANDS.md](docs/SAFE_LOCAL_COMMANDS.md). Если правило здесь расходится с другим документом, действует этот файл, а расхождение нужно сообщить владельцу.

## Проект

Synyp (synyp.kz) — маркетплейс групповых занятий в Казахстане. Преподаватели публикуют группы, родители подают заявки, преподаватели подтверждают зачисление, администратор модерирует публикации. Архитектура — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), бизнес-правила — [BUSINESS_RULES.md](BUSINESS_RULES.md). Интерфейс и сообщения — на русском, имена в коде и API — на английском.

## Финансовая модель

Менять только по решению владельца.

- Акция запуска `LAUNCH_FREE` завершена решением владельца от 22 декабря 2026 года (миграция 30): новые связи получают `ONE_WEEK_LESSON_VALUE`. Связи, созданные во время акции, комиссии не создают никогда. Тариф назначает база; срок (`synyp_admin.commission_promotion`) меняет только владелец. Не ослаблять триггеры `launch_tariff`, `launch_relationship_guard`, `launch_ledger_guard` и `launch_line_guard`.
- Действующий тариф `ONE_WEEK_LESSON_VALUE`: однократная комиссия Synyp равна стоимости фактически проведённых и оплаченных занятий первой семидневной недели ученика.
- Единица комиссии — связь `ParentGroupRelationship` (родитель + группа). Повторное зачисление того же родителя в ту же группу новой комиссии не создаёт.
- `LEGACY_THREE_MONTH_PERCENT` сохраняется только для исторических связей. Новые связи его не получают, тариф связи не меняется.
- Комиссии всех учеников преподавателя собираются в одну ведомость за месяц выставления.
- Финансовая история неизменяема: выпущенные ведомости и строки, занятия, условия связи и `weekStart` защищены триггерами. Исправления — только новыми событиями и строками с причиной и аудитом.
- Родители платят преподавателю вне платформы. Преподаватель сам переводит комиссию Synyp, администратор подтверждает банковское поступление.
- Деньги — целые тиыны (`bigint`); `number` и `parseFloat` для денег не использовать.
- Начало первой недели: до первой ведомости — самая ранняя подтверждённая оплаченная проведённая дата, выпуск закрепляет `weekStart`; более раннее занятие после выпуска становится делом на пересмотр для администратора с MFA. Одобрение записывает только функция `synyp_record_week_revision()`, которая сама пересчитывает решение из журнала (у runtime нет INSERT на таблицы пересмотра); разница против всего выставленного по связи идёт в следующую ведомость ([docs/WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md](docs/WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md)).

## Базы данных, роли и MFA

- `toptap_dev` (`127.0.0.1:5433`) — основная локальная БД с данными владельца, 30 миграций (с 22 декабря 2026 года). Без отдельного разрешения не изменять, не мигрировать и не запускать против неё код с другой версией схемы. `.env.local` указывает именно на неё.
- Тесты — только на `synyp_test` (`127.0.0.1:5434`, tmpfs) с синтетическими пользователями.
- Роли PostgreSQL: `synyp_owner` (владелец объектов, без входа), `synyp_migrator` (миграции и `ops/postgres/runtime-grants.sql` после каждой миграции), `synyp_runtime` (приложение, права проверяются при каждом подключении), `synyp_backup` (только чтение). Не ослаблять права и не подключать приложение под DBA или мигратором.
- `ADMIN` обязан проходить TOTP MFA. Не ослаблять MFA и не добавлять обходов. Роль `ADMIN`, пароль и второй фактор администратора меняет только оператор (`npm run admin:bootstrap`, `npm run admin:operator`); код проверяет `synyp_admin.verify_mfa()` в PostgreSQL. Роль приложения не должна получать права на `synyp_admin`, `role` или `Session.mfaVerifiedAt` ([docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md](docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md)).
- Решения по декларациям преподавателей принимает только доверенный путь: панель вызывает `synyp_admin.request_review`, подтверждение — `npm run finance:admin` под ролью `synyp_finance_admin` с TOTP. Не возвращать `synyp_runtime` права `INSERT` на `TuitionReview` и запись `REVERSAL`; адрес `FINANCE_ADMIN_DATABASE_URL` не класть в окружение публичного приложения ([docs/FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md](docs/FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md)).
- Банковские поступления подтверждает только доверенный путь (`synyp_admin.request_transfer_review` → `npm run finance:admin -- transfers`); зачёт кредитов выполняет только `synyp_admin.settle_credits()`. Не возвращать `synyp_runtime` права `INSERT` на `FinanceReceipt`, `FinanceTransferDecision`, `FinanceAllocation` ([docs/FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md](docs/FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md)).
- Отмену ведомости и закрытие спора принимает только доверенный путь (`synyp_admin.request_statement_action` → `npm run finance:admin -- actions`). Не возвращать `synyp_runtime` права `INSERT` на `FinanceCompensation`, `FinanceCreditReversal` и запись `RESOLVE`/`CANCEL` ([docs/FINANCE_STATEMENT_ACTION_BOUNDARY.md](docs/FINANCE_STATEMENT_ACTION_BOUNDARY.md)).
- Пересмотр первой недели принимает только доверенный путь (`synyp_admin.request_week_revision` → `npm run finance:admin -- revisions`). Не возвращать `synyp_runtime` право `EXECUTE` на `synyp_record_week_revision()` ([docs/FINANCE_WEEK_REVISION_BOUNDARY.md](docs/FINANCE_WEEK_REVISION_BOUNDARY.md)).
- Ведомость выпускает только доверенный путь (`synyp_admin.request_statement_issue` → `npm run finance:admin -- issue`): инструмент считает строки функцией `calculation()` из `src/modules/finance/statement-calculation.ts`, база сверяет каждую строку (`synyp_admin.statement_line_expectation`). Не возвращать `synyp_runtime` INSERT на `FinanceStatement`, `FinanceLine`, `FinanceLineSource`, `FinanceCredit` и запись `weekStart`. Правило расчёта строки меняется одновременно в коде и новой миграцией ([docs/FINANCE_STATEMENT_ISSUE_BOUNDARY.md](docs/FINANCE_STATEMENT_ISSUE_BOUNDARY.md)).
- `npm run finance:admin -- all` подтверждает решения всех видов одним кодом (`synyp_admin.confirm_all`, миграция 25). Шаг TOTP передаётся функциям видов только через `synyp_admin.batch_grant` внутри той же транзакции; не давать доступа к этой таблице никому, кроме владельца; единственное исключение — чтение ролью `synyp_backup` для `pg_dump` (таблица пуста вне транзакции подтверждения, а `ops/backup/create.sh` исключает её данные из копии) ([docs/FINANCE_ADMIN_SINGLE_CODE.md](docs/FINANCE_ADMIN_SINGLE_CODE.md)).
- Казахская версия (решение владельца от 3 декабря 2026 года) — те же страницы под `/kk/...`. Тексты интерфейса — только через `t()`, `tn()` или `msg()` со словарём `src/i18n/kk/*` (ключ — точная русская фраза), внутренние ссылки — через `lp()`. Клиентские компоненты не подключают серверный словарь (`@/i18n/locale`, `@/i18n/server`). Правила, словарик терминов и что пока только на русском — [docs/I18N.md](docs/I18N.md). Адрес `/kk/...` переписывает правило в `next.config.ts`, язык ставит `src/proxy.ts`; `/kk/api` и `/kk/_next` не переписывать (иначе обходится закрытие `/api/internal` в Caddy). Язык меняется только полной загрузкой страницы (переключатель — обычная ссылка). Проверка — `tests/i18n.test.ts`; новый публичный файл добавить в его список.
- Оформление — дизайн-система «Мягкий свет»: цвета, шрифт, скругления и тени задаются токенами в `src/app/globals.css`, пастельные тона предметов — `src/components/ui/tone.tsx`. В компонентах не использовать свои hex-значения и палитру Tailwind (`amber-…`, `slate-…`); единственное исключение — картинки превью ссылок (`next/og`), где CSS-переменных нет: их цвета берутся из `src/components/brand/og-palette.ts`, а совпадение с токенами проверяет `tests/og-palette.test.ts`. Шрифт Nunito хранится в `public/fonts/nunito`; Google Fonts и другие внешние источники не подключать.
- Движение — классы `motion-*`, `hero-mark` и `brand-*` в `src/app/globals.css`, без JavaScript: сдвиги и анимации только внутри `@media (prefers-reduced-motion: no-preference)`, вертикальные (без горизонтальной прокрутки). Появление при прокрутке — `animation-timeline: view()` внутри `@supports`, диапазон кончается не позже `entry 100%`, иначе блок у конца страницы остаётся полупрозрачным; 3D-наклон — только внутри `.stage-frame`, иначе выступ даёт горизонтальную прокрутку. Проверяют E2E M02 и M03. Логотип — монограмма `src/components/brand/logo-mark.tsx`, значок вкладки `src/app/icon.svg`.
- Удаление данных (решение владельца от 22 декабря 2026 года): запрос принимает администратор в панели, выполняет только оператор — `npm run users:erase` под ролью мигратора (`src/admin-tools/erase-personal-data.ts`). Финансовые записи и аудит не трогает. Не давать `synyp_runtime` прав DELETE на `Account` и `TeacherContribution`. Добавляя поле с личными данными, добавьте его в удаление и в `tests/erase-personal-data.test.ts`; срок 30 дней — `src/modules/users/deletion-deadline.ts` и `/privacy`.
- Назначение платежа за комиссию — код ведомости из `src/modules/finance/payment-code.ts`; по нему администратор ищет ведомость в `/admin/finance`. Код ничего не подтверждает: поступление по-прежнему подтверждает только доверенный путь.
- Ошибки API для человека: отказ по `Origin` — `originError()`, остальные — через `describeError()` из `src/modules/auth/error-help.ts` (что произошло и что делать). Адрес поддержки — необязательная публичная переменная `SUPPORT_EMAIL`; разбор частых ошибок — страница `/help`. Утверждения страницы `/for-teachers` следуют `BUSINESS_RULES.md`: меняя условия, меняйте оба.
- CSP задаёт `src/proxy.ts` (nonce на каждый запрос). Не добавлять внешние источники скриптов и `unsafe-inline` в `script-src`; страницы должны оставаться динамическими.
- Метки рекламы и соцсетей (`utm_*`, `fbclid`, `gclid` и т. п.) не должны ломать публичные страницы: каталог, лендинги и страница преподавателя отбрасывают их через `withoutTracking()` из `src/modules/catalog/filters.ts`; прочие неизвестные параметры остаются ошибкой.
- Подборки для поиска — предмет, город, «предмет в городе», «предмет онлайн» (`/subjects/<предмет>/online`) и подготовка к экзамену (`/exams/<экзамен>`, `/exams/<экзамен>/<город>`, `/exams/<экзамен>/online`) — собираются только из опубликованных групп и идут в поиск и sitemap только от `MIN_INDEX_GROUPS` (3) групп (решение владельца от 3 декабря 2026 года); ниже порога страница открывается с `noindex, follow` и без адреса в sitemap. Порог задан один раз в `src/modules/catalog/service.ts`, новые подборки берут его оттуда. Адрес `online` зарезервирован: городу его не давать. Тексты подборок — только факты каталога и то, что есть в `BUSINESS_RULES.md`.
- Лимиты частоты форм без входа (вход, регистрация, ссылки из писем, гостевая форма) считаются по адресу клиента через `clientLimit()` (`src/modules/auth/rate-limit.ts`). Адрес берётся только из заголовка, который ставит Caddy (`header_up X-Synyp-Client-Ip {client_ip}` в `ops/Caddyfile*`, имя заголовка — `SYNYP_CLIENT_IP_HEADER` в `compose.production.yaml`). `X-Forwarded-For` не читать; порт приложения наружу не публиковать, иначе заголовок можно подделать. Без настройки лимиты общие на весь сайт. Гостевая форма проверяет группу, редакцию, места и уровень до всего, что зависит от телефона ([docs/SECURITY_AUDIT_2026-12-04.md](docs/SECURITY_AUDIT_2026-12-04.md)). Вход по email — `loginLimit()` (решение владельца от 4 декабря 2026 года): 5 неудачных попыток за 15 минут на пару «аккаунт + адрес» и потолок 30 на аккаунт, без адреса — 5 на аккаунт; успешный вход попытку возвращает. Не снижать потолок аккаунта до общего лимита пары и не убирать его без решения владельца.
- Образы production собираются только из коммита: `npm run release:images` (`git archive HEAD`).
- Production: роли новой базы — `ops/postgres/new-database-roles.sql` (включая CREATE на базе для `synyp_owner`), права копий — `ops/postgres/backup-reader.sql` после каждой миграции, как `runtime-grants.sql`; полное восстановление — `ops/backup/restore-full.sh` в новую базу. Инструменты оператора на сервере — образ `synyp-operator` (`npm run release:images`) через сервисы `admin-tools` (роль мигратора), `finance-admin` (только `finance-admin.env`) и `tools` (роль приложения); адреса мигратора и финансового администратора не класть в `app.env`. Весь путь новой базы проверяет `npm run db:rehearse-production` ([docs/DEPLOY_PRODUCTION.md](docs/DEPLOY_PRODUCTION.md)).
- Фотографии преподавателей хранятся вне БД в `SYNYP_AVATAR_ROOT`; для каждого окружения — свой каталог. В production — том `avatars`; резервная копия архивирует БД и фото одной парой под блокировкой 709381 (`ops/backup/create.sh`).
- Дата первого занятия для планирования хранится в Enrollment.plannedFirstLessonDate (миграция 19). Фактические занятия и подтверждённые оплаты учитываются существующим финансовым журналом.
- После добавления миграции выполнить `npm run db:manifest` и закоммитить `src/lib/schema-manifest.ts`: по этому списку `/api/health`, `npm run dev` и `npm run start` проверяют, что миграции БД совпадают с кодом. Миграции автоматически не применяются.
- Разделы экзаменов связаны явно через `ExamComponentLink` (миграция 20), с источником и квалификацией; не выводить их из совпадения названий. Предложения уровней проходят административную модерацию.
- Заявки без регистрации (миграция 27): гость — скрытый `PARENT` с `User.guest`, один на телефон; входа, писем и отзывов у него нет (триггеры `guest_*_guard` на `Account`, `Session`, `ActionToken`; CHECK `User_guest_parent`). Телефон гостя преподаватель видит только после одобрения, как контакты зарегистрированного родителя. Не давать `synyp_runtime` UPDATE на `User.guest` и не показывать телефон гостя до одобрения ни в одном ответе. Ответ гостевой формы не должен зависеть от того, что уже есть у телефона (иначе номер можно подобрать), имя гостя — только в `Application.guestName`. Гостевые заявки не переносятся в аккаунт без проверки телефона кодом (решение владельца от 1 декабря 2026 года).
- Предохранители команд (проверка схемы, `--apply`, `--confirm`, изолированный `test:http`) не обходить и не ослаблять без решения владельца.

## Безопасность

- Не выводить содержимое `.env*`, ключи, пароли, токены и cookies в ответы, отчёты, логи и коммиты. Перед коммитом проверять изменения на секреты.
- Без отдельного разрешения владельца запрещено: менять `toptap_dev` и выполнять её миграции; удалять данные, Docker-тома и пользовательские файлы; production-деплой; push и публикация; слияние веток; переписывание истории и force push; смена паролей и секретов; изменение финансовой модели.
- Запрещённые и опасные команды перечислены в [docs/SAFE_LOCAL_COMMANDS.md](docs/SAFE_LOCAL_COMMANDS.md). Не запускать `npm run dev`, `npm run start` и Docker-сервис `app` против `toptap_dev` из ветки с другим набором миграций (`src/lib/schema-manifest.ts`): проверка схемы сверяет журнал PostgreSQL и при несовместимой схеме возвращает HTTP 503; её не обходить. Ранние ветки без манифеста (до 14 миграций) такой проверки не имели и могли вернуть `ready: true` при отсутствующих таблицах.

## Git и совместная работа Claude и Codex

- Перед задачей: `git status`, текущая ветка, актуальная базовая ветка. Чужие незакоммиченные изменения не трогать и не перезаписывать.
- Каждая задача — в своей тематической ветке от согласованной базы: `claude/<тема>` для Claude Code, `codex/<тема>` для Codex.
- Не использовать `git reset --hard`, `git clean`, `git checkout -f`, `git stash` для чужих изменений, `push --force` и `rebase` опубликованных веток.
- Коммиты тематические. Перед коммитом — проверка состава изменений и секретов.
- После задачи — отчёт: изменённые файлы, выполненные тесты с результатом, SHA коммитов, что не проверено.
- Не сливать и не отправлять ветки без разрешения.
- Решения и ограничения записывать: правила — в этот файл, состояние — в [docs/STATUS.md](docs/STATUS.md).

| Работа                                             | Порядок                                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Основная разработка                                | Claude Code (основной AI-разработчик с 7 ноября 2026 года)                                |
| Отдельные задачи                                   | Codex по поручению владельца, в своей ветке                                               |
| Финансовая модель, миграции, права PostgreSQL, MFA | Только по задаче владельца; одна ветка одновременно; второй агент делает ревью до слияния |
| Одна ветка                                         | Один агент. Параллельная работа двух агентов в одних файлах не допускается                |
| `AGENTS.md`, `docs/STATUS.md`                      | Обновляет агент, завершивший задачу; противоречия решает владелец                         |

## Окружение и проверки

- Node.js 22, npm, Docker Desktop с Linux containers (контекст `desktop-linux`).
- Проверки: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`; полный набор — `npm run test:all`. Подробности и риски — [docs/SAFE_LOCAL_COMMANDS.md](docs/SAFE_LOCAL_COMMANDS.md).
- Покрытие — `npm run test:coverage`, нагрузка — `npm run test:load` (сборка на 3003 с `synyp_test` и 3000 синтетических групп). Меняя запрос каталога (`publicCte` в `src/modules/catalog/service.ts`) или его индексы, прогоните `test:load`: подзапрос свободных мест держится на индексе `ParentGroupRelationship(groupId)` (миграция 29), без него главная при 3000 групп отвечала 500. `npm test -- <файл>` всегда пересоздаёт пароли ролей `synyp_test`; unit-файл без БД запускайте через `npx vitest run <файл>`.
- Сборку текущей ветки делать только с тестовым `DATABASE_URL`, иначе Next.js возьмёт `.env.local`.
- Git на Windows работает с `core.autocrlf=true`: часть файлов в рабочем дереве имеет CRLF, в репозитории — LF.
- Next.js 16 отличается от прежних версий: см. блок в начале файла и `node_modules/next/dist/docs/`.

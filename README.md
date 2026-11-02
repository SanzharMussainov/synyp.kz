# synyp.kz

Маркетплейс групповых занятий в Казахстане. Текущий результат — **этап 2: PostgreSQL и авторизация**. Каталог, заявки, финансовая логика и публичный запуск ещё не реализованы.

## Запуск

Требуются Node.js 22, npm и Docker Desktop с Linux containers. Выполните из корня:

```powershell
npm ci
npm run setup:local
docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml up -d db test-db mailpit
npm run db:generate
npm run db:migrate
npm run dev
```

Откройте http://127.0.0.1:3000. Для регистрации и тестирования используйте только синтетические данные. После запроса подтверждения или восстановления пароля выполните во втором терминале `npm run mail:send` и откройте локальную почту http://127.0.0.1:8025. Реальный SMTP запрещён кодом.

Название настраивается через APP_NAME. Все локальные пароли/ключи создаются в игнорируемых .env.local и .env.docker; они не попадают в Git. Существующие настройки сохраняются. Производственные секреты не используйте. Прямой запуск и Docker app используют порт 3000 — не запускайте их одновременно.

## Проверки

```powershell
npm run typecheck
npm run lint
npm run build
npm test
npm run format:check
```

`npm test` применяет миграции и запускает интеграционные тесты на отдельной PostgreSQL synyp_test:5434. Только эта тестовая база очищается; рабочая база не затрагивается. Vitest проверяет реальные сессии Better Auth, Argon2id, роли, токены, профиль, rate limits, Mailpit. `npm run test:smoke` проверяет главную/404 при работающем HTTP-сервере.

## Серверные команды

- `npm run admin:bootstrap` — интерактивно создать первого администратора; ввод пароля скрыт. Затем отправить очередь и подтвердить email.
- `npm run mail:send` — доставить очередь в локальный Mailpit.
- `npm run retention:cleanup` — удалить только истёкшие технические токены/сессии/счётчики/письма.
- `npm run retention:policy -- ACCOUNT 365` — пример предлагаемой настройки, не юридически установленный срок; автоматическое удаление аккаунтов не включается.
- `npm run db:dev -- --name описание` — создать следующую миграцию при разработке.

Seed с пользователями отсутствует. Создавайте синтетические аккаунты через интерфейс; административного аккаунта с общим паролем нет.

## Docker

```powershell
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker exec app npm run db:migrate
docker compose --env-file .env.docker exec app npx tsx scripts/mail.ts
```

Основной compose не публикует PostgreSQL. compose.local.yaml добавляет loopback-порт 5433 для Node-разработки и отдельную тестовую БД на 5434. Mailpit доступен только на loopback. Остановка с сохранением рабочей базы:

```powershell
docker compose --env-file .env.docker -f compose.yaml -f compose.local.yaml down
```

Не добавляйте `-v`, если нужны данные. Тестовая база находится в tmpfs и исчезает после удаления контейнера. Dockerfile пока только для разработки: devDependencies присутствуют намеренно. Финальный runtime-образ на этапе 9 обязан исключать dev-инструменты; перед deployment повторить npm audit и npm audit --omit=dev.

## Документация

- [Этап 2: запуск, ручные проверки, модель безопасности, ограничения](docs/PHASE_2.md).
- [Архитектура и проект полной БД](docs/ARCHITECTURE.md); фактическая схема этапа 2 — prisma/schema.prisma.
- [Бизнес-правила](BUSINESS_RULES.md), включая постоянную комиссионную связь родитель/группа.
- [Безопасность и приватность](SECURITY_AND_PRIVACY.md).
- [План девяти этапов](docs/IMPLEMENTATION_PLAN.md).
- [Исторический отчёт этапа 1](docs/PHASE_1_REPORT.md).

Структура: src/app — страницы/API, src/components — UI, src/modules — серверные сервисы, prisma — схема и миграции, tests — интеграционные проверки, scripts — локальные команды. Названия полей/API — английские, интерфейс и сообщения — русские. Казахский язык добавляется позднее.

## До публичного запуска

Обязательны TOTP MFA администратора, правовая проверка Казахстана, утверждение сроков хранения/удаления, проверка backups и восстановления, защищённый SMTP, production Docker/Caddy и повторный аудит зависимостей. MFA ещё не реализована; DEPLOYMENT_ENV=production блокирует auth. Данные, резервные копии и логи должны проектироваться для размещения в Казахстане. VPS сам по себе не гарантирует юридического соответствия. Никакого production-deployment без отдельного согласования.

Известный принятый долг: 17 moderate в цепочке dev-инструментов ESLint/minimatch. Без force-fix, несовместимых overrides и major-обновлений без разрешения. Текущий runtime-аудит и результаты проверок отражаются в отчёте этапа 2.

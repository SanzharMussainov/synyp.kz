# Исправление первой недели и регрессия

> Отчёт от 8 ноября 2026 года. Ветка `claude/week-anchor-fix` от `b9a2186`. `toptap_dev`, её данные, миграции и секреты не менялись; push, merge, reset, clean, принудительный checkout и production не выполнялись.

Исправление C + B до выпуска первой ведомости реализовано без новой миграции и без ослабления ограничений. Подтверждение корректировки после выпуска требует новой таблицы — по вашему условию она не создавалась, анализ в разделе 7. Docker Desktop из среды Claude по-прежнему недоступен, поэтому полный прогон на Windows, Playwright, Mailpit и настоящий `prisma migrate deploy` не выполнены. Для них подготовлены команды в разделе 9.

## 1. Итоговые бизнес-правила первой недели

Тариф `ONE_WEEK_LESSON_VALUE`, единица — связь родитель–группа.

**До выпуска первой строки ведомости по связи**

- Начало недели — самая ранняя местная дата проведённого занятия с подтверждённой администратором оплатой. Берётся дата проведения, а не дата платежа.
- Неделя — семь последовательных местных календарных дат, включая первую.
- Начало предварительное. Если позже подтверждена оплата более раннего проведённого занятия, неделя пересчитывается целиком.
- Выпуск первой ведомости невозможен, пока у преподавателя есть непроверенные декларации (это действовало и раньше) и пока рассчитанная неделя не закончилась.
- Оплата более позднего занятия не одобряется, пока по связи есть непроверенная оплата более раннего занятия (прежняя защита сохранена).

**Выпуск**

- Первая выпущенная строка закрепляет `weekStart`.
- В аудит пишется событие `finance.week.start-fixed.<дата>`.

**После выпуска**

- `weekStart` и выпущенные документы автоматически не меняются.
- Подтверждённое более раннее занятие не отклоняется и не теряется. В аудит пишется `finance.week.earlier-lesson-after-issue`.
- Администратор с MFA видит на финансовой странице текущий расчёт, расчёт всего нового периода и разницу. Пересчитывается весь период: занятия могут как выйти из недели, так и войти в неё.
- Вторая независимая комиссия по той же связи не начисляется.
- Подтверждение корректировки ещё не реализовано (раздел 7). До него новых строк по этому случаю не создаётся.

**Без изменений:** частичные и полные возвраты в пределах недели, поздние оплаты занятий недели, отсутствие начислений за последующие недели и повторные зачисления, `LEGACY_THREE_MONTH_PERCENT`, кредиты и сводная ведомость.

Проведённое, но неоплаченное раннее занятие выпуск не блокирует: оплаты может не быть вовсе. Если её подтвердят после выпуска, случай попадёт к администратору.

## 2. Изменённые файлы

| Файл                                             | Изменение                                                                                                      |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `src/modules/finance/service.ts`                 | Предварительное начало недели в `calculation()`, закрепление при выпуске, случаи для администратора, аудит     |
| `src/components/finance/page.tsx`                | Предварительное начало недели; для администратора — старый и новый расчёт и разница                            |
| `tests/finance.test.ts`                          | `WEEK-ANCHOR-*`: ORDER, LATE, UNPAID, GUARD, ISSUE-GATE, AFTER-ISSUE, AFTER-ISSUE-PLUS                         |
| `scripts/test-schema-compat.mjs`, `package.json` | `npm run test:schema-compat`: настоящий Prisma, 10 и 13 миграций во временной `synyp_compat`                   |
| Документы                                        | Этот отчёт, `BUSINESS_RULES.md`, `AGENTS.md`, `STATUS.md`, `SAFE_LOCAL_COMMANDS.md`, `WEEK_ANCHOR_ANALYSIS.md` |

## 3. Миграции

Новых миграций нет, их по-прежнему 13. Триггеры, ограничения и права PostgreSQL для финансов не менялись:

- запись `weekStart` при выпуске — переход `null` → дата, его разрешает существующий `synyp_week_terms_guard`;
- `synyp_runtime` уже имел `UPDATE` на `ParentGroupRelationship`;
- аудит пишется в существующую `AuditEvent`.

## 4. Права PostgreSQL для проверки схемы

Проверено на изолированной БД, не на `toptap_dev`:

- **Выдача.** `ops/postgres/runtime-grants.sql` даёт `synyp_runtime` только `SELECT ("migration_name", "finished_at", "rolled_back_at") ON "_prisma_migrations"`.
- **Отказы.** Под `synyp_runtime` чтение `logs`, `checksum` и `SELECT *`, а также `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` дают 42501 (тест `SCHEMA-GRANT`). DDL недоступен: роль не владелец и не имеет `CREATE` (`PG-RUNTIME`, `PG-DENY`).
- **Повторное применение.** `runtime-grants.sql` применяется повторно без ошибок, и у runtime остаются ровно три столбца: `REVOKE ALL` в начале файла снимает и права на столбцы.
- **Совместимая схема.** Проверка под `synyp_runtime` возвращает готовность 200 (`HEALTH`, `SCHEMA-DB`).
- **Несовместимая схема.** Недостающая миграция (`HEALTH`, 503), откаченная и незавершённая (`SCHEMA-STATE`), неизвестная (`preflight`) обнаруживаются.
- **Ответ клиенту.** Публичный ответ — только `{"ready": false}`, без имён миграций, SQL и текста ошибки.
- **Синтетическая копия `toptap_dev`.** На копии с 10 миграциями и правами релиза `3306793` без нового права проверка сообщает 42501. С правом она называет три недостающие миграции, с 13 миграциями — проходит.

В `toptap_dev` право не применялось.

## 5. Результаты тестов

Среда:

- Linux-окружение на вашей машине, копия ветки;
- зависимости — `npm ci --ignore-scripts` с Linux-модулями;
- PostgreSQL 17.11 (npm-пакет `embedded-postgres`), локаль `en_US.utf8`;
- роли созданы штатным `scripts/security-test-env.mjs`;
- `migrate deploy` заменён эмулятором: тот же SQL и та же таблица `_prisma_migrations`.

Это не Docker и не настоящий Prisma.

| Проверка                                                                                                                                                            | Результат |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `npm run typecheck`                                                                                                                                                 | PASS      |
| `npm run lint`                                                                                                                                                      | PASS      |
| `npm run build` (с `DATABASE_URL` на недоступную тестовую БД)                                                                                                       | PASS      |
| `finance` — 38 тестов: 7 новых `WEEK-ANCHOR`, недельные, legacy, возвраты, кредиты, конкуренция, идемпотентность                                                    | 38 / 38   |
| `schema-compat`, `schema-health`, `postgres-security`, `weekly-calculation`, `review-policy`, `avatar-image`, `avatar-store`, `catalog`, `teaching`, `applications` | 81 / 81   |
| `admin`, `contributions` (отзывы, фото, MFA модерации), `auth` (MFA, сессии)                                                                                        | 55 / 57   |
| Итого Vitest                                                                                                                                                        | 174 / 176 |

Не прошли два теста, которым нужен Mailpit:

- `auth` — «доставляет письмо только в локальный Mailpit»;
- `contributions` — «REV reminders…».

Оба падают на `sendPendingMail`. Они **не закрыты**: загрузка Mailpit в среду Claude запрещена, обходить запрет я не стал.

| Не выполнено в среде Claude                                                 | Причина                                                                                 |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `npm test` и `npm run test:all` штатно на Windows                           | Нет доступа к Docker Desktop                                                            |
| `npm run test:e2e` (Playwright), в том числе с runtime-образом и томом фото | Нет Docker, Chromium и Mailpit                                                          |
| Два теста Mailpit                                                           | Нет Mailpit                                                                             |
| Настоящий `prisma migrate deploy`                                           | Двоичный schema engine для Linux не загружается (`binaries.prisma.sh` недоступен)       |
| `npm run test:schema-compat`                                                | По той же причине; загрузка конфигурации Prisma проверена, остановка на загрузке движка |

## 6. Настоящий Prisma migrate deploy

Не выполнен: в Linux-среде Claude Prisma требует загрузить schema engine с `binaries.prisma.sh`, а этот адрес недоступен. На Windows движок уже есть в `node_modules/@prisma/engines`.

Он будет запущен на вашей машине:

- в `npm test` через `scripts/security-test-env.mjs` — все 13 миграций в `synyp_test`;
- в `npm run test:schema-compat` — 10, затем все миграции во временную `synyp_compat`;
- образом мигратора в E2E с `TEST_MIGRATOR_IMAGE`.

## 7. Остаточные риски и подтверждение корректировки после выпуска

**Подтверждение корректировки после выпуска требует миграции.** `weekStart` защищён триггером, а хранить решение администратора в журнале аудита для расчёта денег небезопасно. Предлагаемый план (не реализован):

- новая таблица только для добавления `CommissionWeekCorrection`: связь, прежнее и новое начало, прежний и новый расчёт, администратор, причина, время. Защищается `synyp_finance_immutable`, runtime получает только `SELECT` и `INSERT`;
- команда администратора с MFA подтверждает случай. Она проверяет, что предложенная разница не изменилась с момента показа;
- расчёт берёт начало недели из последней корректировки;
- уже выставленное по недельной связи сопоставляется по связи, а не по `serviceMonth`. Иначе перенос начала в другой месяц выставит комиссию дважды;
- следующая ведомость получает компенсирующую строку на разницу.

Ограничения при этом не ослабляются, но миграцию и новые права нужно утвердить вам.

**Другие риски:**

- Связи, у которых `weekStart` уже записан прежним кодом без выпуска, остаются закреплёнными. В `toptap_dev` таких нет: на 6 ноября связей нет вообще.
- Неделя, полностью возвращённая до выпуска, не создаёт строки и не закрепляет начало. Начало остаётся предварительным.
- Новая версия на основной БД не станет готовой без нового права на `_prisma_migrations`. Так задумано.
- Полный прогон на Windows, E2E, том фотографий на Linux runtime и два теста Mailpit ещё не выполнены.

## 8. Git

| SHA       | Сообщение                                                                 |
| --------- | ------------------------------------------------------------------------- |
| `e8667d0` | fix(finance): start the first commission week at the earliest paid lesson |
| `652f7b3` | test: real Prisma check of 10 versus 13 migrations on the test database   |
| следующий | docs: этот отчёт и обновления правил                                      |

Ветка `claude/week-anchor-fix`; предыдущие ветки не тронуты. Рабочее дерево на Windows сейчас переключено на эту ветку.

## 9. Команды для полного прогона на вашей машине

Только тестовая среда: `test-db` (`127.0.0.1:5434`, tmpfs), Mailpit, приложение на 3002/3003. Основная `db`, приложение на 3001 и `toptap_dev` не затрагиваются. PowerShell из корня проекта:

```powershell
git status                      # должно быть пусто, ветка claude/week-anchor-fix
$env:DOCKER_CONTEXT = 'desktop-linux'
New-Item -ItemType Directory -Force .docker-local | Out-Null
npm run test:env
npm run db:generate
npm run typecheck   *> .docker-local\regress-typecheck.log
npm run lint        *> .docker-local\regress-lint.log
$env:DATABASE_URL = 'postgresql://unavailable@127.0.0.1:5434/synyp_test'
npm run build       *> .docker-local\regress-build.log
Remove-Item Env:DATABASE_URL
npm test            *> .docker-local\regress-test.log      # настоящий Prisma, ожидается 176/176
npm run test:schema-compat *> .docker-local\regress-schema-compat.log
npm run test:e2e    *> .docker-local\regress-e2e.log
npm run test:all    *> .docker-local\regress-all.log
```

Linux runtime и том фотографий. Образы собираются из закоммиченного снимка:

```powershell
$sha = git rev-parse --short=8 HEAD
$src = Join-Path $env:TEMP "synyp-$sha"
New-Item -ItemType Directory -Force $src | Out-Null
git archive --format=tar HEAD | tar -x -C $src
docker build -f "$src\Dockerfile.production" --target runtime -t "synyp-runtime:$sha" $src
docker build -f "$src\Dockerfile.production" --target migrator -t "synyp-migrator:$sha" $src
$env:E2E_USE_RUNTIME_IMAGE = '1'
$env:E2E_RUNTIME_IMAGE = "synyp-runtime:$sha"
$env:TEST_MIGRATOR_IMAGE = "synyp-migrator:$sha"
npm run test:e2e *> .docker-local\regress-e2e-runtime.log
Remove-Item Env:E2E_USE_RUNTIME_IMAGE, Env:E2E_RUNTIME_IMAGE, Env:TEST_MIGRATOR_IMAGE
```

После прогона с runtime-образом тестовые ресурсы удаляются только по точным именам:

```powershell
docker ps -aq --filter "name=synyp-avatar-restore-" | ForEach-Object { docker rm -f $_ }
docker volume ls -q --filter "name=synyp-avatar-test-" | ForEach-Object { docker volume rm $_ }
```

Не используйте `docker volume prune`, `docker system prune` и `docker compose down -v`.

## 10. Что нужно для переключения основной локальной БД

Отдельной задачей и только с вашего письменного разрешения:

1. Полный прогон из раздела 9 без ошибок, включая два теста Mailpit, E2E с runtime-образом и `test:schema-compat`.
2. Ваше решение по корректировке после выпуска: принять текущее поведение или утвердить миграцию из раздела 7.
3. Решение о порядке слияния веток и о релизе из закоммиченного SHA.
4. MFA администратора в `toptap_dev` и отдельный `SYNYP_AVATAR_ROOT` основного окружения.
5. Окно обслуживания:
   - остановить запись;
   - сделать свежую зашифрованную копию и проверить восстановление;
   - отрепетировать на копии: 3 миграции через `synyp_migrator`, затем `runtime-grants.sql` с новым правом, `db:schema-check` и readiness.
6. Применение к `toptap_dev` тем же порядком: `npm run db:schema-check` должен показать 13 миграций, readiness — 200.
7. Новый релиз в `%LOCALAPPDATA%\Synyp\releases\<sha>` и правка закреплённого пути в `scripts/local-app.ps1`.
8. Сохранённый план отката: релиз `3306793` и копия до миграции.

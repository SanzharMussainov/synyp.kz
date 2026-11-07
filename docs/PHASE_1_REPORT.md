# Отчёт этапа 1

> **Исторический документ.** Отчёт этапа 1 (2 ноября 2026 года). Фиксирует состояние на дату и не обновляется. Текущее состояние — [STATUS.md](STATUS.md), правила — [AGENTS.md](../AGENTS.md) и [BUSINESS_RULES.md](../BUSINESS_RULES.md).

Дата: 2 ноября 2026, Asia/Qyzylorda. Реализована только основа проекта. Production deployment не выполнялся; этап 2 не начат.

## Что создано

- Next.js 16.4.3, React 19.3.1, TypeScript strict + noUncheckedIndexedAccess, Tailwind 4; точные версии — package-lock.json.
- shadcn/ui: components.json, cn, CSS tokens и компонент Button на Radix Slot / CVA.
- Русские layout, начальная страница, 404, словарь и настройка бренда; системные шрифты без сетевых загрузок.
- Модульная структура; Dockerfile и Compose для разработки, изолированный PostgreSQL с постоянным томом.
- Проект схемы БД и ER-диаграмма, утверждённые правила, план, README, требования безопасности и приватности.

## Выполненные команды и результаты

| Команда                                                                               | Фактический результат                                                                                                  |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `node --version` / `npm --version`                                                    | v22.20.0 / 10.9.3                                                                                                      |
| `npm view next version --fetch-retries=0 --fetch-timeout=15000`                       | В sandbox сначала EACCES; повтор с разрешённым сетевым доступом: 16.4.3                                                |
| `npm view react version --fetch-retries=0 --fetch-timeout=15000`                      | 19.3.1                                                                                                                 |
| `npm install --fetch-retries=0 --fetch-timeout=30000`                                 | Код 0, 368 пакетов, lockfile создан; 17 moderate audit предупреждений                                                  |
| `npm run format`                                                                      | Код 0; исходники и документация отформатированы                                                                        |
| `npm run typecheck`                                                                   | Код 0; типы маршрутов сгенерированы, TypeScript без ошибок                                                             |
| `npm run lint`                                                                        | Первый запуск: 1 ошибка Link и 1 предупреждение PostCSS; исправлены, повторный запуск код 0                            |
| `npm run format:check`                                                                | Код 0, форматирование соответствует Prettier                                                                           |
| `npm run build`                                                                       | Код 0; финальная сборка компилируется, типы проходят, страницы `/` и `/_not-found` генерируются                        |
| `Copy-Item -LiteralPath .env.example -Destination .env.local`                         | Создан игнорируемый локальный конфиг без секретов                                                                      |
| `npm run dev`                                                                         | Сервер готов на 127.0.0.1:3000; остановлен Ctrl+C после проверки                                                       |
| `npm run test:smoke`                                                                  | Код 0 на dev: HTTP 200, русский SSR, якорь, noindex, отсутствие x-powered-by, русская HTTP 404                         |
| `npm start -- --port 3001`                                                            | Собранное приложение запускается локально                                                                              |
| `$env:SMOKE_BASE_URL='http://127.0.0.1:3001'; npm run test:smoke`                     | Код 0 на собранном приложении, те же проверки                                                                          |
| `npm audit --json`                                                                    | Код 1: 17 moderate в цепочке dev-инструментов, корневая advisory minimatch GHSA-g3hv-75wg-m249                         |
| `npm audit --omit=dev`                                                                | Код 0: 0 известных уязвимостей в runtime-зависимостях по результату этой проверки                                      |
| `npm view eslint-config-next@16.4.3 peerDependencies --json`                          | ESLint >=9; совместимость уточнена отдельно                                                                            |
| `npm view eslint version` / `npm view eslint-plugin-react peerDependencies --json`    | ESLint 10.14.0 доступен, но React plugin заявляет поддержку до 9; принудительное несовместимое обновление не применено |
| `npm ls --depth=0`                                                                    | Код 0; перечень версий, два дополнительных optional wasm-пакета помечены extraneous                                    |
| `docker compose version`                                                              | v5.6.0                                                                                                                 |
| `docker info --format '{{.ServerVersion}}'`                                           | Сначала daemon недоступен; после запуска Docker Desktop — 29.8.2                                                       |
| `docker desktop start`                                                                | Код 0, Docker Desktop запущен                                                                                          |
| `$env:POSTGRES_PASSWORD='[удалено]'; docker compose config --quiet` | Первоначально ошибка имени проекта из-за кириллического имени папки; после `name: toptap-dev` конфигурация валидна     |

Дополнительные завершённые проверки:

- `$env:POSTGRES_PASSWORD='[удалённый локальный пароль]'; docker compose up --build -d` — код 0, образ собран, приложение и PostgreSQL запущены.
- `docker compose ps` с тем же окружением — оба контейнера `healthy`; приложение опубликовано только на 127.0.0.1:3000, порт PostgreSQL на хост не опубликован.
- `docker compose exec -T db pg_isready -U toptap_dev -d toptap_dev` — код 0, accepting connections.
- `npm run test:smoke` против Docker на порту 3000 — код 0.
- `docker compose --env-file .env.docker down` — код 0; контейнеры остановлены и удалены, том сохранён. Локальный `npm start` остановлен Ctrl+C. Docker Desktop оставлен запущенным.

Браузерная проверка: страница dev открыта во встроенном браузере, проверен screenshot и дерево доступности. Первая попытка перехода к порту 3001 после остановки dev попала на страницу ошибки соединения; повторное открытие новой вкладки успешно. Собранная версия визуально проверена при 390 × 844, нажатие «Что уже готово» меняет адрес на `/#ready`. Временный размер браузера сброшен. Отдельный браузерный E2E-набор не создавался.

## Известные ограничения

ESLint 9 помечен upstream как неподдерживаемый; переход на 10 ограничен текущей peer-совместимостью eslint-plugin-react. Audit предупреждения касаются minimatch и зависимых dev-инструментов; принудительный откат Next/ESLint, предлагаемый audit, не применялся. Перед публичным запуском требуется повторная проверка и совместимое обновление. Отсутствие runtime-advisories не означает полной безопасности.

Нет реализации auth, Prisma/migrations, каталога, финансов, MFA, production инфраструктуры, backup/restore. Это граница этапа 1, а не готовый маркетплейс. TOTP MFA и правовая проверка обязательны до публичного запуска.

## Ручная проверка

Из корня: `npm ci`, `npm run dev`. На http://127.0.0.1:3000 видны название, русский заголовок и отметка этапа 1. Кнопка «Что уже готово» ведёт к разделу. Проверьте Tab-навигацию и видимый focus, экран шириной 390px и desktop. Несуществующий путь показывает русскую 404. Изменение APP_NAME в .env.local и перезапуск меняют бренд. Docker-инструкция — в README.

## Созданные файлы

```text
AGENTS.md (автоматически создан Next.js dev)
.dockerignore
.editorconfig
.env.example
.env.docker.example
.gitignore
.npmrc
.prettierignore
.prettierrc.json
package.json
package-lock.json
tsconfig.json
next.config.ts
postcss.config.mjs
eslint.config.mjs
components.json
Dockerfile
compose.yaml
README.md
BUSINESS_RULES.md
SECURITY_AND_PRIVACY.md
docs/ARCHITECTURE.md
docs/IMPLEMENTATION_PLAN.md
docs/PHASE_1_REPORT.md
scripts/smoke.mjs
public/.gitkeep
src/hooks/.gitkeep
src/app/layout.tsx
src/app/page.tsx
src/app/not-found.tsx
src/app/globals.css
src/components/ui/button.tsx
src/i18n/ru.ts
src/lib/config.ts
src/lib/utils.ts
src/modules/auth/README.md
src/modules/users/README.md
src/modules/teacher-profiles/README.md
src/modules/catalog/README.md
src/modules/groups/README.md
src/modules/applications/README.md
src/modules/enrollments/README.md
src/modules/payments/README.md
src/modules/commissions/README.md
src/modules/moderation/README.md
src/modules/notifications/README.md
src/modules/administration/README.md
```

Локальные генерируемые/игнорируемые файлы: `.env.local`, `.env.docker`, `next-env.d.ts`, `.next/`, `node_modules/`, `tsconfig.tsbuildinfo`. `.env.docker` содержит только синтетический локальный пароль, соответствующий тестовому тому `toptap-dev_postgres_data`; реальных секретов и пользовательских данных нет. Для повторного запуска использовать этот файл; не применять его в production.

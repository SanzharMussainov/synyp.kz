# Запуск Synyp на своём сервере (production)

> Составлено 1 декабря 2026 года (Claude Code) по файлам репозитория: `compose.production.yaml`, `Dockerfile.production`, `ops/`, `scripts/`. Сам запуск на сервере по этой инструкции ещё никто не выполнял. Production разворачивает только владелец; `AGENTS.md` запрещает агентам деплой без его разрешения.

## Как читать эту инструкцию

- Команды в блоках копируйте целиком, по одной.
- `<ТАК>` — место, куда нужно вставить своё значение. Угловые скобки не вводите.
- **[Решает владелец]** — здесь нужно ваше решение или ваши данные.
- **[Нет в репозитории]** — для этого шага в проекте пока нет готового способа. Не придумывайте его сами, поручите разработчику (Claude Code) до запуска.
- Пароли, ключи и коды никому не пересылайте и не вставляйте в чат. Храните их в менеджере паролей, например KeePassXC или Bitwarden.

Как устроен сайт на сервере. Всё работает в Docker, четыре части:

| Часть                | Что это                                         | Где данные                           |
| -------------------- | ----------------------------------------------- | ------------------------------------ |
| `db`                 | PostgreSQL 17, база `synyp`. Снаружи недоступна | том Docker `pgdata`                  |
| `app`                | Сайт (Next.js). Образ `synyp-runtime:<SHA12>`   | фото преподавателей в томе `avatars` |
| `proxy`              | Caddy: HTTPS-сертификат и порты 80/443          | тома `caddy_data`, `caddy_config`    |
| `migrator`, `backup` | Запускаются вручную: миграции и резервная копия | —                                    |

## 1. Что купить

### Сервер (VPS)

| Параметр    | Минимум                 | Рекомендуется     | Почему                                                                                                         |
| ----------- | ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------- |
| Процессор   | 2 vCPU                  | 2–4 vCPU          | На сервере работают только PostgreSQL, Node.js и Caddy. Сборка образов идёт на вашем компьютере, не на сервере |
| Память      | 2 ГБ                    | 4 ГБ              | В `compose.production.yaml` нет ограничений памяти; запас нужен PostgreSQL                                     |
| Диск        | 40 ГБ SSD               | 80 ГБ SSD/NVMe    | Образы старых версий (для отката), база, фото, локальные копии в `/var/lib/synyp/backup`                       |
| Архитектура | x86_64 (amd64)          | x86_64            | Образы собираются на Windows с Docker Desktop под amd64. Сервер на ARM не подойдёт                             |
| Система     | Ubuntu 24.04 LTS        | Ubuntu 24.04 LTS  | Команды ниже написаны для Ubuntu                                                                               |
| Где         | Дата-центр в Казахстане | Алматы или Астана | Персональные данные пользователей должны храниться в Казахстане; домен `.kz` тоже требует сервер в Казахстане  |
| Адрес       | Постоянный IPv4         | Постоянный IPv4   | На него будет указывать домен                                                                                  |

**[Решает владелец]** Провайдер VPS. Проверьте у него: дата-центр в РК, постоянный IPv4, доступ по SSH-ключу, снимки (snapshots) диска.

**[Решает владелец]** Второе хранилище для резервных копий — отдельный небольшой сервер в Казахстане с доступом по SSH (хватит 1 vCPU, 1 ГБ, диск под копии). Копии на том же VPS не спасут при его потере. Без этого хранилища раздел 10 не настроить.

### Домен

Купите `synyp.kz` у аккредитованного регистратора домена `.kz`. При регистрации могут спросить IP сервера — укажите IPv4 вашего VPS.

## 2. Записи DNS

В панели регистратора (или DNS-провайдера) создайте:

| Тип       | Имя                             | Значение                                           | Зачем                                                    |
| --------- | ------------------------------- | -------------------------------------------------- | -------------------------------------------------------- |
| A         | `@` (synyp.kz)                  | `<IPv4 СЕРВЕРА>`                                   | Сам сайт                                                 |
| CAA       | `@`                             | `0 issue "letsencrypt.org"`                        | Необязательно: сертификат выдаёт только Let's Encrypt    |
| TXT       | `@`                             | SPF от почтового сервиса                           | Письма сайта не попадают в спам (раздел 9)               |
| TXT/CNAME | по инструкции почтового сервиса | DKIM от почтового сервиса                          | Подпись писем (раздел 9)                                 |
| TXT       | `_dmarc`                        | `v=DMARC1; p=none; rua=mailto:<АДРЕС ДЛЯ ОТЧЁТОВ>` | Политика почты; позже можно ужесточить до `p=quarantine` |

Важно:

- Запись `AAAA` (IPv6) не создавайте, если не уверены, что IPv6 на сервере работает.
- `www.synyp.kz` сейчас не обслуживается: в `ops/Caddyfile` указан только основной домен. Запись `www` не создавайте, пока разработчик не добавит переадресацию в `Caddyfile`.
- Проверка с вашего компьютера (PowerShell): `nslookup synyp.kz` — должен показать IP сервера. Изменения DNS расходятся от нескольких минут до суток.

## 3. Первая настройка сервера

Провайдер даст IP и вход для `root`. Все команды этого раздела — на сервере.

### 3.1. SSH-ключ на вашем компьютере

В PowerShell на Windows (если ключа ещё нет):

```powershell
ssh-keygen -t ed25519
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub
```

Вторая команда покажет публичный ключ (одна строка, начинается с `ssh-ed25519`). Его можно показывать, это не секрет. Файл без `.pub` — секретный, никому не передавайте.

### 3.2. Пользователь для работы

Войдите на сервер: `ssh root@<IP СЕРВЕРА>`. Затем:

```bash
adduser deploy
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh
nano /home/deploy/.ssh/authorized_keys
```

В редакторе вставьте строку публичного ключа, сохраните (`Ctrl+O`, `Enter`, `Ctrl+X`). Затем:

```bash
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys
```

Не закрывая это окно, откройте второе окно PowerShell и проверьте: `ssh deploy@<IP СЕРВЕРА>`, затем `sudo whoami` (должно ответить `root`). Дальше работайте под `deploy`.

### 3.3. Запрет входа по паролю и под root

```bash
sudo nano /etc/ssh/sshd_config.d/10-synyp.conf
```

Содержимое файла:

```
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
```

```bash
sudo sshd -t
sudo systemctl reload ssh
```

Снова проверьте вход `ssh deploy@<IP СЕРВЕРА>` в новом окне. Только после этого закройте окно с `root`.

### 3.4. Межсетевой экран (firewall)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo ufw status
```

Важно: порты, которые публикует Docker, обходят `ufw`. Поэтому никогда не публикуйте порт PostgreSQL (5432) в compose-файлах. В `compose.production.yaml` наружу открыты только 80 и 443 — так и должно остаться.

### 3.5. Обновления и время

```bash
sudo apt update
sudo apt full-upgrade -y
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
timedatectl
```

В выводе `timedatectl` должно быть `System clock synchronized: yes`. Точное время обязательно: коды второго фактора (TOTP) администратора проверяет база по часам сервера. Часовой пояс оставьте UTC: таймеры в `ops/systemd` написаны в UTC.

Если после обновления система просит перезагрузку: `sudo reboot`.

## 4. Установка Docker

Официальный способ для Ubuntu (репозиторий Docker):

```bash
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
```

Последняя команда должна напечатать `Hello from Docker!`.

Пользователя `deploy` в группу `docker` не добавляем: доступ к Docker равен правам `root`. Все команды Docker — через `sudo`.

## 5. Как образы попадают на сервер

Так задумано в проекте: образы собираются **только из коммита** командой `npm run release:images` (`scripts/build-release-images.mjs`). Она берёт `git archive HEAD`, собирает два образа, проверяет их слои на секреты и **ничего никуда не отправляет**. Реестра образов (registry) в проекте нет. Поэтому образы переносим файлом.

### 5.1. Сборка на вашем компьютере (Windows, PowerShell, папка проекта)

Нужна ветка, которую вы решили выпускать (обычно `main`), без незакоммиченных изменений.

```powershell
git status
npm run release:images
```

В конце будет `PASS: образы собраны из коммита и проверены` и две строки вида `synyp-runtime:<SHA12> sha256:...`. **Запишите оба `sha256:`** — это отпечатки образов для проверки на сервере.

Сохраните образы и служебные файлы того же коммита в отдельную папку (не в папку проекта):

```powershell
$tag = (git rev-parse HEAD).Substring(0,12)
$out = "$env:USERPROFILE\synyp-release"
New-Item -ItemType Directory -Force $out
docker --context desktop-linux save -o "$out\synyp-images-$tag.tar" "synyp-runtime:$tag" "synyp-migrator:$tag"
git archive --format=tar -o "$out\synyp-ops-$tag.tar" HEAD compose.production.yaml ops
scp "$out\synyp-images-$tag.tar" "$out\synyp-ops-$tag.tar" deploy@<IP СЕРВЕРА>:/tmp/
$tag
```

Последняя команда покажет `<SHA12>` — 12 символов, они нужны дальше.

Служебные файлы (`compose.production.yaml`, `ops/`) берите только через `git archive`, не копируйте из рабочей папки Windows: там у части файлов окончания строк CRLF, и скрипты `bash` на сервере сломаются.

### 5.2. Загрузка на сервер

```bash
sudo docker load -i /tmp/synyp-images-<SHA12>.tar
sudo docker image inspect --format '{{.Id}}' synyp-runtime:<SHA12> synyp-migrator:<SHA12>
```

Отпечатки `sha256:` должны совпасть с записанными в 5.1. Если не совпали — не продолжайте.

```bash
sudo mkdir -p /opt/synyp
sudo tar -xf /tmp/synyp-ops-<SHA12>.tar -C /opt/synyp
sudo docker pull postgres:17-bookworm
sudo docker pull caddy:2-alpine
rm /tmp/synyp-images-<SHA12>.tar /tmp/synyp-ops-<SHA12>.tar
```

### 5.3. Короткая команда `dc`

Почти все команды дальше — это `docker compose` с одними и теми же файлами. Чтобы не набирать длинную строку, создайте сокращение:

```bash
echo "alias dc='sudo docker compose --env-file /etc/synyp/compose.env -f /opt/synyp/compose.production.yaml'" >> ~/.bashrc
source ~/.bashrc
```

Дальше `dc` означает `sudo docker compose --env-file /etc/synyp/compose.env -f /opt/synyp/compose.production.yaml`.

## 6. Закрытые файлы настроек

Все секреты лежат вне папки проекта, в `/etc/synyp`, с правами только для `root`.

### 6.1. Создать файлы

```bash
sudo install -d -m 700 /etc/synyp
sudo install -m 600 /opt/synyp/ops/release/compose.env.example /etc/synyp/compose.env
sudo install -m 600 /opt/synyp/ops/release/app.env.example /etc/synyp/app.env
sudo install -m 600 /opt/synyp/ops/release/monitor.env.example /etc/synyp/monitor.env
sudo install -m 600 /dev/null /etc/synyp/migrator.env
sudo install -m 600 /dev/null /etc/synyp/backup.env
sudo install -m 600 /dev/null /etc/synyp/offsite.env
sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/synyp/db-bootstrap.password'
```

Последняя команда создаёт пароль суперпользователя базы `synyp_dba`. Он действует только при первом создании базы. Сохраните его копию в менеджере паролей: `sudo cat /etc/synyp/db-bootstrap.password`.

### 6.2. Сгенерировать секреты

Выполните 8 раз и каждое значение сразу сохраните в менеджере паролей под своим именем:

```bash
openssl rand -hex 32
```

| Имя в менеджере паролей      | Куда идёт                                                 |
| ---------------------------- | --------------------------------------------------------- |
| `AUTH_SECRET`                | `app.env`                                                 |
| `MFA_ENCRYPTION_KEY`         | `app.env`                                                 |
| `MAIL_ENCRYPTION_KEY`        | `app.env`                                                 |
| `MAIL_WORKER_SECRET`         | `app.env`                                                 |
| пароль `synyp_migrator`      | `migrator.env` и команда `\password` (раздел 7)           |
| пароль `synyp_runtime`       | `app.env` и команда `\password`                           |
| пароль `synyp_backup`        | `backup.env` и команда `\password`                        |
| пароль `synyp_finance_admin` | только на компьютере администратора и команда `\password` |

`MFA_ENCRYPTION_KEY` и `MAIL_ENCRYPTION_KEY` **нельзя менять** после запуска: очередь писем станет нечитаемой. Потеря этих значений — тоже проблема, поэтому копия в менеджере паролей обязательна.

### 6.3. `/etc/synyp/compose.env`

```bash
sudo nano /etc/synyp/compose.env
```

```
SYNYP_IMAGE=synyp-runtime:<SHA12>
SYNYP_MIGRATOR_IMAGE=synyp-migrator:<SHA12>
SYNYP_DOMAIN=synyp.kz
SYNYP_DATABASE=synyp
ACME_EMAIL=<АДРЕС ДЛЯ ПИСЕМ LET'S ENCRYPT>
APP_ENV_FILE=/etc/synyp/app.env
MIGRATOR_ENV_FILE=/etc/synyp/migrator.env
DB_BOOTSTRAP_FILE=/etc/synyp/db-bootstrap.password
BACKUP_ENV_FILE=/etc/synyp/backup.env
BACKUP_DIR=/var/lib/synyp/backup
BACKUP_PUBLIC_KEY=/etc/synyp/backup-public.asc
BACKUP_UID=1000
BACKUP_GID=1000
```

`ACME_EMAIL` — **[Решает владелец]** адрес, на который Let's Encrypt пишет о проблемах с сертификатом.

### 6.4. `/etc/synyp/app.env` — это и есть `APP_ENV_FILE`

```bash
sudo nano /etc/synyp/app.env
```

```
APP_NAME=synyp.kz
SITE_URL=https://synyp.kz
APP_ORIGIN=https://synyp.kz
DEPLOYMENT_ENV=production
PRODUCTION_APPROVED=no
DATABASE_URL=postgresql://synyp_runtime:<ПАРОЛЬ synyp_runtime>@db:5432/synyp
AUTH_SECRET=<AUTH_SECRET>
MFA_ENCRYPTION_KEY=<MFA_ENCRYPTION_KEY>
MAIL_ENCRYPTION_KEY=<MAIL_ENCRYPTION_KEY>
MAIL_WORKER_SECRET=<MAIL_WORKER_SECRET>
SMTP_MODE=disabled
SMTP_PROVIDER_APPROVED=no
SMTP_HOST=
SMTP_PORT=465
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
CATALOG_DEMO_MODE=false
SUPPORT_EMAIL=<АДРЕС ПОДДЕРЖКИ>
PLATFORM_BANK_PAYMENT_DETAILS=<РЕКВИЗИТЫ ДЛЯ ПЕРЕВОДА КОМИССИИ, ОДНОЙ СТРОКОЙ>
```

Пояснения:

- `SITE_URL` и `APP_ORIGIN` — ровно `https://synyp.kz`, без `/` в конце. Иначе сайт не запустится (`src/modules/auth/settings.ts`).
- `PRODUCTION_APPROVED=no` блокирует сайт: `/api/health` отвечает «не готов», и Caddy не стартует. Меняете на `yes` в разделе 8 — **[Решает владелец]**.
- `SUPPORT_EMAIL` — **[Решает владелец]** публичный адрес поддержки; показывается на `/help` и в сообщениях об ошибках. Этой переменной нет в `app.env.example`. Если адреса пока нет — удалите строку целиком, на `/help` будет написано, что адрес не указан.
- `PLATFORM_BANK_PAYMENT_DETAILS` — **[Решает владелец]** реквизиты, которые преподаватели видят в «Платежах Synyp». Необязательно; до 1 января 2027 года действует акция без комиссии. Если реквизитов пока нет — удалите строку целиком, иначе преподаватели увидят текст-заглушку из угловых скобок. Этой переменной тоже нет в `app.env.example`, она читается в `src/components/finance/page.tsx`.
- SMTP заполняется в разделе 9.
- `FINANCE_ADMIN_DATABASE_URL` и `MIGRATION_DATABASE_URL` сюда **не добавлять никогда**.

### 6.5. `/etc/synyp/migrator.env`

```bash
sudo nano /etc/synyp/migrator.env
```

```
MIGRATION_DATABASE_URL=postgresql://synyp_migrator:<ПАРОЛЬ synyp_migrator>@db:5432/synyp
```

`backup.env`, `offsite.env`, `monitor.env` и ключ резервных копий заполняются в разделах 10–11.

## 7. Первый запуск базы, роли и миграции

Порядок взят из скриптов проекта (`ops/postgres/*.sql`, `scripts/main-migration-apply.mjs`, `scripts/security-test-env.mjs`). Целиком на новой пустой базе production он ещё не проверялся — см. «Что не проверено» в конце.

### 7.1. Запустить только базу

```bash
cd /opt/synyp
dc up -d db
dc ps
```

Подождите, пока у `db` появится `healthy` (повторите `dc ps` через полминуты).

### 7.2. Роли (от имени суперпользователя `synyp_dba`)

```bash
cd /opt/synyp
dc exec -T db psql -U synyp_dba -d synyp -v ON_ERROR_STOP=1 < ops/postgres/new-database-roles.sql
dc exec -T db psql -U synyp_dba -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/main-db-prerequisites.sql
dc exec -T db psql -U synyp_dba -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/finance-admin-role.sql
```

- `new-database-roles.sql` создаёт `synyp_owner` (владелец объектов, без входа), `synyp_migrator` и `synyp_runtime`.
- `main-db-prerequisites.sql` даёт `synyp_owner` право создавать схемы. Без него миграция `202611090002_admin_privilege_hardening` (схемы `synyp_admin`, `synyp_crypto`, расширение `pgcrypto`) остановится.
- `finance-admin-role.sql` создаёт роль `synyp_finance_admin` для доверенного финансового инструмента.

Если любая команда напечатала `ERROR` — остановитесь и покажите вывод разработчику.

### 7.3. Пароли ролей

```bash
dc exec db psql -U synyp_dba -d synyp
```

Внутри `psql` по очереди (каждый раз дважды вставьте соответствующий пароль из менеджера паролей; ввод не виден):

```
\password synyp_migrator
\password synyp_runtime
\password synyp_finance_admin
\q
```

### 7.4. Миграции

```bash
dc run --rm migrator
dc run --rm migrator migrate status
```

Первая команда применяет все миграции (`prisma migrate deploy`), вторая должна ответить `Database schema is up to date!`.

### 7.5. Права приложения (от имени `synyp_migrator`)

По правилам проекта это делается **после каждой миграции**:

```bash
cd /opt/synyp
dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/runtime-grants.sql
dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/finance-admin-grants.sql
```

### 7.6. Роль для резервных копий

```bash
dc exec -T db psql -U synyp_dba -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/backup-reader.sql
dc exec db psql -U synyp_dba -d synyp
```

Внутри `psql`:

```
\password synyp_backup
\q
```

Не меняйте роли и права вручную сверх этих файлов: приложение при каждом подключении проверяет, что у `synyp_runtime` нет лишних прав, и откажется работать.

## 8. Запуск сайта и HTTPS

Перед этим шагом: DNS из раздела 2 уже указывает на сервер (`nslookup synyp.kz`), порты 80 и 443 открыты.

**[Решает владелец]** Разрешить публичный запуск. Это решение — после проверок из раздела 16 (юридические тексты, почта, резервные копии). Технически сайт без него не стартует.

```bash
sudo nano /etc/synyp/app.env
```

Поменяйте `PRODUCTION_APPROVED=no` на `PRODUCTION_APPROVED=yes`. Затем:

```bash
dc up -d
dc ps
```

Запустятся `avatars-init` (один раз выдаёт права на папку фото и завершается), `app`, `proxy`. Через 1–2 минуты у `db`, `app`, `proxy` должно быть `healthy`. Caddy сам получит сертификат Let's Encrypt и будет его продлевать.

Проверки:

```bash
curl -s https://synyp.kz/api/health
curl -sI http://synyp.kz | head -n 3
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://synyp.kz/api/internal/mail
sudo ss -tlnp
```

| Команда              | Правильный ответ                                        |
| -------------------- | ------------------------------------------------------- |
| health               | `{"ready":true}`                                        |
| `http://`            | `308 Permanent Redirect` на `https://synyp.kz/`         |
| `/api/internal/mail` | `404` — внутренний адрес закрыт снаружи                 |
| `ss -tlnp`           | Слушаются только 22, 80, 443. Порта 5432 быть не должно |

Если что-то не так:

- `app` не `healthy` или health `{"ready":false}`: `dc logs --tail=100 app`. Строка `Readiness: ...` скажет причину (схема БД, права, настройки).
- Нет сертификата: `dc logs --tail=100 proxy`. Обычно DNS ещё не обновился или закрыт порт 80.

## 9. Почта (SMTP)

Без почты пользователи не подтвердят email, а **администратора без подтверждённого email создать нельзя** (раздел 12). Поэтому почту настраивают до администратора.

**[Решает владелец]** Почтовый сервис (например, SendPulse или другой с SMTP). Проверьте с юристом, где он хранит данные: адреса пользователей — персональные данные. В `PRODUCTION_READINESS_CHECKLIST.md` это отдельное условие.

1. В почтовом сервисе подтвердите домен `synyp.kz` и добавьте в DNS его записи SPF и DKIM, затем DMARC (раздел 2).
2. Возьмите у сервиса: адрес SMTP-сервера, порт, логин, пароль SMTP.
3. Заполните `app.env`:

```bash
sudo nano /etc/synyp/app.env
```

```
SMTP_MODE=approved-tls
SMTP_PROVIDER_APPROVED=yes
SMTP_HOST=<SMTP-СЕРВЕР ИЗ КАБИНЕТА СЕРВИСА>
SMTP_PORT=465
SMTP_USER=<ЛОГИН SMTP>
SMTP_PASSWORD=<ПАРОЛЬ SMTP>
SMTP_FROM=Synyp <noreply@synyp.kz>
```

`SMTP_PORT`: 465 (сразу TLS) или 587 (STARTTLS). Другие режимы код не разрешает: проверка сертификата обязательна, без TLS письмо не уйдёт.

4. Применить и включить отправку по таймеру (раз в минуту):

```bash
dc up -d app
sudo cp /opt/synyp/ops/systemd/synyp-*.service /opt/synyp/ops/systemd/synyp-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start synyp-mail.service
sudo systemctl status synyp-mail.service --no-pager
sudo systemctl enable --now synyp-mail.timer
```

5. Проверка: зарегистрируйте на сайте тестовый аккаунт на свой второй адрес и дождитесь письма. Если письма нет: `sudo journalctl -u synyp-mail.service -n 30 --no-pager` и `dc logs --tail=50 app`. В журналы адреса и тексты писем не пишутся — это нормально.

## 10. Резервные копии

Как это устроено в проекте: `ops/backup/create.sh` (сервис `backup`) делает копию базы и фото одной парой, шифрует их **открытым** GPG-ключом и пишет в `/var/lib/synyp/backup`. `ops/backup/offsite.sh` отправляет копии по SSH на второе хранилище в Казахстане и сверяет контрольную сумму. Таймер — каждый день в 02:00 UTC. **Закрытый ключ на сервере не хранится никогда** — только у вас.

### 10.1. Ключ шифрования (на вашем компьютере)

**[Решает владелец]** Создайте GPG-ключ на своём компьютере (на Windows — программа Gpg4win/Kleopatra, или команда `gpg --full-generate-key`). Затем:

```powershell
gpg --fingerprint
gpg --armor --export <ОТПЕЧАТОК> > backup-public.asc
```

- Отпечаток (fingerprint) — 40 символов 0–9 и A–F. Запишите его **без пробелов**.
- Закрытый ключ сохраните в двух местах вне сервера (например, зашифрованная флешка и менеджер паролей). Потеряли закрытый ключ — потеряли все копии.

Отправьте открытый ключ на сервер: `scp backup-public.asc deploy@<IP СЕРВЕРА>:/tmp/`. На сервере:

```bash
sudo install -m 644 /tmp/backup-public.asc /etc/synyp/backup-public.asc
rm /tmp/backup-public.asc
sudo install -d -m 700 -o 1000 -g 1000 /var/lib/synyp/backup
sudo nano /etc/synyp/backup.env
```

```
PGPASSWORD=<ПАРОЛЬ synyp_backup>
BACKUP_RECIPIENT=<ОТПЕЧАТОК 40 СИМВОЛОВ БЕЗ ПРОБЕЛОВ>
```

### 10.2. Первая копия вручную

```bash
cd /opt/synyp
dc run --rm -T backup
```

Должны напечататься два имени: `synyp-<дата>-....dump.gpg` и `synyp-avatars-<дата>-....tar.gpg`.

Если появилась ошибка `permission denied for schema synyp_admin` — это известный пробел (у роли `synyp_backup` нет доступа к служебной схеме). Не выдавайте права вручную: это решение о безопасности, поручите его разработчику.

### 10.3. Второе хранилище (offsite)

**[Решает владелец]** Второй сервер в Казахстане, пользователь на нём (лучше без права удалять файлы) и папка для копий, например `/srv/synyp-backup`.

На основном сервере (копии отправляет `root` через systemd, поэтому ключ — у `root`):

```bash
sudo ssh-keygen -t ed25519 -f /root/.ssh/synyp_backup -N ""
sudo cat /root/.ssh/synyp_backup.pub
```

Добавьте этот открытый ключ в `~/.ssh/authorized_keys` пользователя на втором сервере. Затем на основном сервере:

```bash
sudo nano /root/.ssh/config
```

```
Host synyp-backup
    HostName <IP ВТОРОГО СЕРВЕРА>
    User <ПОЛЬЗОВАТЕЛЬ НА ВТОРОМ СЕРВЕРЕ>
    IdentityFile /root/.ssh/synyp_backup
```

```bash
sudo ssh synyp-backup true
```

На вопрос об отпечатке ответьте `yes` только если он совпадает с отпечатком, который показывает провайдер второго сервера. После этого отпечаток закреплён: скрипты подключаются только с проверкой (`StrictHostKeyChecking=yes`).

```bash
sudo nano /etc/synyp/offsite.env
```

```
BACKUP_DIR=/var/lib/synyp/backup
KZ_BACKUP_HOST=synyp-backup
KZ_BACKUP_PATH=/srv/synyp-backup
```

Проверка полного цикла и включение таймера:

```bash
sudo systemctl start synyp-backup.service
sudo journalctl -u synyp-backup.service -n 30 --no-pager
sudo systemctl enable --now synyp-backup.timer
```

Старые копии сами не удаляются ни на сервере, ни во втором хранилище — **[Нет в репозитории]** правило хранения и очистки. Пока следите за местом (мониторинг предупредит при 85 %).

**[Решает владелец]** Как часто делать копии (сейчас раз в сутки — значит, при аварии можно потерять до суток данных) и сколько их хранить.

### 10.4. Проверка восстановления

Копия считается рабочей только после пробного восстановления. Делайте его на **своём компьютере** (там закрытый ключ), не на сервере. Скрипты `ops/backup/restore.sh` и `restore-avatars.sh` восстанавливают только в новую пустую базу с именем `synyp_restore_...` и в пустую папку — рабочую базу они не трогают.

> Порядок ниже собран из стандартных команд Docker и этих скриптов, в проекте он не прописан и не испытан. Первую проверку лучше провести вместе с разработчиком.

1. Скачайте пару файлов одного запуска (`.dump.gpg`, `.tar.gpg` и оба `.sha256`) **со второго хранилища** в новую папку, например `C:\synyp-restore`. Туда же положите экспорт закрытого ключа `backup-private.asc` (из Kleopatra или `gpg --armor --export-secret-keys <ОТПЕЧАТОК>`).
2. В PowerShell, в папке проекта:

```powershell
docker run -d --name synyp-restore-db -e POSTGRES_PASSWORD=restore-test-only -e POSTGRES_DB=synyp_restore_test postgres:17-bookworm
docker run --rm -it --network container:synyp-restore-db -v C:\synyp-restore:/work -v "${PWD}\ops\backup:/scripts:ro" -e PGHOST=127.0.0.1 -e PGUSER=postgres -e PGPASSWORD=restore-test-only -e PGDATABASE=synyp_restore_test postgres:17-bookworm bash
```

3. Внутри открывшейся оболочки:

```bash
apt-get update && apt-get install -y pinentry-curses
export GPG_TTY=$(tty)
gpg --import /work/backup-private.asc
bash /scripts/restore.sh /work/<ИМЯ ФАЙЛА>.dump.gpg
psql -c 'SELECT count(*) FROM "User"'
bash /scripts/restore-avatars.sh /work/<ИМЯ ФАЙЛА>.tar.gpg /tmp/avatars-check
find /tmp/avatars-check -type f | wc -l
exit
```

Число пользователей и фото должно совпасть с тем, что вы ожидаете.

4. Уберите за собой: `docker rm -f synyp-restore-db`, затем удалите `C:\synyp-restore` целиком (там закрытый ключ и данные).

Важно: эта проверка доказывает, что копию можно расшифровать и прочитать. **[Нет в репозитории]** порядок аварийного восстановления рабочего сайта из копии (с ролями и правами). Его должен подготовить разработчик до запуска.

## 11. Мониторинг

`ops/monitor/check.sh` каждые 5 минут проверяет: здоровье `db`, `app`, `proxy`, ответ `https://synyp.kz/api/health`, срок сертификата (тревога, если меньше 14 дней), заполнение диска (тревога от 85 %) и свежесть резервных копий (не старше 26 часов).

```bash
sudo nano /etc/synyp/monitor.env
```

```
SYNYP_DOMAIN=synyp.kz
BACKUP_DIR=/var/lib/synyp/backup
MONITOR_ALERT_COMMAND=
```

```bash
sudo systemctl start synyp-monitor.service
sudo journalctl -u synyp-monitor.service -n 20 --no-pager
sudo systemctl enable --now synyp-monitor.timer
```

Должно быть `synyp monitor: all checks passed`. Пока резервные копии не настроены, проверка копий будет ругаться — это ожидаемо.

Без `MONITOR_ALERT_COMMAND` ошибки пишутся только в журнал сервера, и вы их не увидите. **[Решает владелец]** Как получать тревоги: скрипт уведомления (почта, Telegram) или внешний сервис проверки доступности, который раз в несколько минут открывает `https://synyp.kz/api/health`. Готового скрипта уведомления в проекте нет.

## 12. Администратор с MFA

Правила проекта: роль `ADMIN`, пароль и второй фактор администратора меняет только оператор командами `npm run admin:bootstrap` и `npm run admin:operator`. Обходов MFA нет и не будет.

**[Нет в репозитории]** Способ запустить эти команды против базы на сервере. Они работают через Node.js и `tsx` из папки проекта (на вашем компьютере), а база production находится во внутренней сети Docker без открытого порта. В образе сайта этих инструментов нет. Перед запуском поручите разработчику добавить безопасный способ подключения (например, SSH-туннель к порту базы, открытому только на `127.0.0.1` сервера) и записать его сюда. Не открывайте порт 5432 наружу сами.

Когда подключение будет, порядок такой (`synyp` — имя базы production; без `--confirm-database=synyp` команды работают только с тестовой базой):

1. Создать администратора. Скрипт спросит email и пароль (не меньше 12 символов, ввод скрыт):

   ```powershell
   npm run admin:bootstrap -- --confirm-database=synyp
   ```

2. Подтвердить email: откройте `https://synyp.kz/resend-verification`, введите адрес администратора, перейдите по ссылке из письма. Нужна работающая почта (раздел 9).
3. Настроить второй фактор:

   ```powershell
   npm run admin:operator -- enroll-mfa --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp
   ```

   Команда один раз покажет ключ, ссылку для приложения-аутентификатора (Google Authenticator, Aegis и т. п.) и **10 резервных кодов**. Добавьте ключ в приложение, коды запишите на бумагу или в менеджер паролей и очистите экран. Повторно их не показать.

4. Проверка: `npm run admin:operator -- status --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp` → «Роль ADMIN; второй фактор настроен».
5. Войдите на `https://synyp.kz/login`, введите код из приложения. Проверьте вход одним резервным кодом (он после этого сгорит — у вас останется 9).

**[Решает владелец]** Кто ещё будет администратором и кто хранит резервные коды. При потере телефона и всех кодов: `admin:operator -- reset-mfa`, затем снова `enroll-mfa`.

После входа заполните справочники (города, категории, предметы) в кабинете администратора: новая база пустая. Данные из локальной базы `toptap_dev` сами не переносятся — **[Решает владелец]** нужен ли перенос; это отдельная задача для разработчика.

## 13. Финансовый инструмент администратора

Решения по декларациям, банковским поступлениям, отмене ведомостей, пересмотру первой недели и выпуск ведомостей подтверждает только `npm run finance:admin` с кодом TOTP администратора. Панель на сайте только создаёт запросы.

- Роль `synyp_finance_admin` и её пароль созданы в разделе 7.
- Адрес подключения `FINANCE_ADMIN_DATABASE_URL` хранится **только на компьютере администратора**. Никогда — в `/etc/synyp/app.env` или на сервере.
- Запуск (один код TOTP на все решения):

  ```powershell
  npm run finance:admin -- all --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp
  ```

- Как и в разделе 12, **[Нет в репозитории]** способ подключиться с вашего компьютера к базе на сервере. На вашем компьютере файл `.env.finance-admin.local` указывает на локальную `toptap_dev` — его для production не используйте и не перезаписывайте.
- До 1 января 2027 года действует акция без комиссии, поэтому выпуск ведомостей до этой даты не нужен.

## 14. Выпуск обновления

Делайте в спокойное время: сайт будет недоступен 1–3 минуты.

1. На своём компьютере выполните раздел 5.1 для новой версии и запишите новый `<SHA12>` и отпечатки.
2. На сервере загрузите образы и проверьте отпечатки (`docker load`, `docker image inspect` — как в 5.2). **Старые образы не удаляйте** — они нужны для отката.
3. Обновите служебные файлы, сохранив старые:

   ```bash
   sudo mv /opt/synyp /opt/synyp-<СТАРЫЙ SHA12>
   sudo mkdir -p /opt/synyp
   sudo tar -xf /tmp/synyp-ops-<НОВЫЙ SHA12>.tar -C /opt/synyp
   ```

4. Свежая резервная копия:

   ```bash
   sudo systemctl start synyp-backup.service
   sudo journalctl -u synyp-backup.service -n 20 --no-pager
   ```

5. В `/etc/synyp/compose.env` замените оба тега `<СТАРЫЙ SHA12>` на `<НОВЫЙ SHA12>` (`sudo nano /etc/synyp/compose.env`).
6. Миграции и права (если новых миграций нет, команды просто ничего не изменят):

   ```bash
   cd /opt/synyp
   dc stop app
   dc run --rm migrator
   dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/runtime-grants.sql
   dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/finance-admin-grants.sql
   dc up -d
   dc restart proxy
   dc ps
   curl -s https://synyp.kz/api/health
   ```

   Запомните, писал ли `migrator`, что применил новые миграции (`Applying migration ...`) — от этого зависит откат.

7. Если в новой версии менялись файлы в `ops/systemd`, скопируйте их снова и выполните `sudo systemctl daemon-reload`.

Если разработчик предупредил, что новая миграция требует отдельных шагов (новые роли, права), выполняйте их по его инструкции до шага 6.

## 15. Откат

**Новых миграций не было** (`migrator` ничего не применял):

```bash
sudo nano /etc/synyp/compose.env
```

Верните старые теги `<СТАРЫЙ SHA12>`. Если меняли `/opt/synyp`, верните старую папку:

```bash
sudo mv /opt/synyp /opt/synyp-broken-<НОВЫЙ SHA12>
sudo mv /opt/synyp-<СТАРЫЙ SHA12> /opt/synyp
dc up -d
dc restart proxy
curl -s https://synyp.kz/api/health
```

**Новые миграции были применены:** старая версия не запустится — она видит незнакомые миграции и отвечает `ready:false`. Так задумано. Миграции назад не откатываются. Варианты:

- исправление новой версией от разработчика (предпочтительно);
- восстановление базы из копии, сделанной в шаге 4 раздела 14. При этом пропадут все изменения после копии. **[Нет в репозитории]** готового порядка восстановления рабочей базы — только с разработчиком.

Никогда не выполняйте `docker compose down -v`, `docker volume rm`, `docker volume prune`, `docker system prune --volumes`: они удаляют базу и фото.

## 16. Проверка перед открытием сайта

Отметьте каждый пункт сами.

**Сервер и доступ**

- [ ] VPS в Казахстане, Ubuntu 24.04, x86_64; снимки диска у провайдера включены.
- [ ] Вход только по SSH-ключу, `root` по SSH закрыт, `ufw` включён (22, 80, 443).
- [ ] `sudo ss -tlnp` — порта 5432 нет.
- [ ] `timedatectl` — `System clock synchronized: yes`.
- [ ] Файлы `/etc/synyp/*` с правами `600` (кроме `backup-public.asc`), копии всех секретов — в менеджере паролей.

**Сайт**

- [ ] Образы собраны `npm run release:images` из нужного коммита; отпечатки на сервере совпали; `<SHA12>` записан.
- [ ] `dc run --rm migrator migrate status` — `Database schema is up to date!`.
- [ ] `https://synyp.kz/api/health` — `{"ready":true}`; `http://` переадресует на `https://`; `/api/internal/mail` — 404.
- [ ] В браузере: главная, каталог, регистрация, вход, `/help` (виден `SUPPORT_EMAIL`), `/for-teachers`, телефон 375 px без горизонтальной прокрутки.
- [ ] Гостевая заявка и заявка с аккаунтом на тестовой группе; тестовые данные потом удалены через администратора.

**Почта**

- [ ] SPF, DKIM, DMARC добавлены; письмо подтверждения приходит и не попадает в спам.
- [ ] `synyp-mail.timer` включён.

**Администратор**

- [ ] Администратор создан, email подтверждён, MFA настроена, вход по резервному коду проверен.
- [ ] Резервные коды хранятся у ответственного вне сервера.
- [ ] Справочники заполнены.

**Резервные копии и наблюдение**

- [ ] Ручная копия создана, отправлена во второе хранилище, контрольная сумма сверена.
- [ ] Пробное восстановление базы и фото на своём компьютере прошло.
- [ ] Закрытый GPG-ключ хранится в двух местах вне сервера.
- [ ] `synyp-backup.timer` и `synyp-monitor.timer` включены; проверка мониторинга проходит; решено, как приходят тревоги.

**Решения владельца** (из `docs/PRODUCTION_READINESS_CHECKLIST.md` и `docs/STATUS.md`)

- [ ] `/terms` и `/privacy` проверены юристом (сейчас это черновики без реквизитов оператора).
- [ ] Почтовый сервис и место хранения данных согласованы.
- [ ] Учёт комиссии согласован с бухгалтером (до 1 января 2027 года — акция без комиссии).
- [ ] Принято решение `PRODUCTION_APPROVED=yes`.

## Что в этой инструкции не проверено

- Порядок раздела 7 (роли → `main-db-prerequisites.sql` → миграции → права) на новой пустой базе production целиком не прогонялся. Тесты проекта готовят базу похожим, но не тем же путём (`scripts/security-test-env.mjs`).
- Вход в `psql` внутри контейнера без пароля (`dc exec ... psql -U ...`) опирается на стандартную настройку образа `postgres:17-bookworm` (локальный вход доверенный). Тот же приём использует `scripts/migrate-main-database.mjs`.
- Создание копии ролью `synyp_backup` на базе со всеми 27 миграциями не проверялось; по коду ожидается ошибка доступа к схеме `synyp_admin` (раздел 10.2).
- Пробное восстановление (10.4), запуск администраторских команд против сервера (12, 13) и аварийное восстановление рабочей базы в проекте не описаны.

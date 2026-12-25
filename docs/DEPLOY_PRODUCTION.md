# Запуск Synyp на своём сервере (production)

> Составлено 1 декабря 2026 года (Claude Code) по файлам репозитория: `compose.production.yaml`, `Dockerfile.production`, `ops/`, `scripts/`. Сам запуск на сервере по этой инструкции ещё никто не выполнял. Production разворачивает только владелец; `AGENTS.md` запрещает агентам деплой без его разрешения.

## Как читать эту инструкцию

- Команды в блоках копируйте целиком, по одной.
- `<ТАК>` — место, куда нужно вставить своё значение. Угловые скобки не вводите.
- **[Решает владелец]** — здесь нужно ваше решение или ваши данные.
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
| A         | `www`                           | `<IPv4 СЕРВЕРА>`                                   | `www.synyp.kz` ведёт на `synyp.kz`                       |
| CAA       | `@`                             | `0 issue "letsencrypt.org"`                        | Необязательно: сертификат выдаёт только Let's Encrypt    |
| TXT       | `@`                             | SPF от почтового сервиса                           | Письма сайта не попадают в спам (раздел 9)               |
| TXT/CNAME | по инструкции почтового сервиса | DKIM от почтового сервиса                          | Подпись писем (раздел 9)                                 |
| TXT       | `_dmarc`                        | `v=DMARC1; p=none; rua=mailto:<АДРЕС ДЛЯ ОТЧЁТОВ>` | Политика почты; позже можно ужесточить до `p=quarantine` |

Важно:

- Запись `AAAA` (IPv6) не создавайте, если не уверены, что IPv6 на сервере работает.
- Запись `www` нужна: Caddy получает сертификат и для `www.synyp.kz` и переадресует его на `synyp.kz`. Без неё в журнале `proxy` будут ошибки сертификата для `www`.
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

Часть обновлений (ядро, `libc`) начинает работать только после перезагрузки. Когда служебные файлы окажутся в `/opt/synyp` (раздел 5.2), включите ночную перезагрузку: сервер перезагрузится в 03:00 по Алматы и только если этого требует обновление.

```bash
sudo install -m 644 /opt/synyp/ops/host/52synyp-auto-reboot /etc/apt/apt.conf.d/52synyp-auto-reboot
```

В выводе `timedatectl` должно быть `System clock synchronized: yes`. Точное время обязательно: коды второго фактора (TOTP) администратора проверяет база по часам сервера. Часовой пояс оставьте UTC: таймеры в `ops/systemd` написаны в UTC.

Если после обновления система просит перезагрузку: `sudo reboot`.

### 3.6. Блокировка ботов и выход сайта в интернет

Выполняется после раздела 6, когда есть `/opt/synyp` и `/etc/synyp/app.env` с настройками почты, и до первого запуска сайта.

Боты, которые подбирают вход по SSH, блокируются на час, при повторах — до суток:

```bash
sudo apt install -y fail2ban
sudo install -m 644 /opt/synyp/ops/host/fail2ban-synyp.local /etc/fail2ban/jail.d/synyp.local
sudo systemctl enable fail2ban && sudo systemctl restart fail2ban
sudo fail2ban-client status sshd
```

Если заблокирован ваш адрес, подождите час или войдите через консоль в кабинете хостинга: `sudo fail2ban-client set sshd unbanip <IP>`.

Приложение выходит наружу только к почтовому серверу из `SMTP_HOST` (`ops/firewall/egress.sh`). Майнер или другая программа, попавшая внутрь через сайт, не дотянется до своих серверов:

```bash
sudo cp /opt/synyp/ops/systemd/synyp-egress.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now synyp-egress.service synyp-egress.timer
sudo journalctl -u synyp-egress.service -n 3 --no-pager
```

Правило ставится до запуска Docker и каждые 10 минут обновляет адрес почтового сервера. После смены `SMTP_HOST` или `SMTP_PORT` выполните `sudo systemctl start synyp-egress.service`. Если сайту понадобится другой внешний сервис, его адрес добавляют в этот скрипт; сеть `web` приложению не возвращать.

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

Запускайте в основной папке проекта, где лежат `.env.local` и другие локальные настройки: проверка ищет в образах именно их значения. В отдельной рабочей копии (worktree) без этих файлов она остановится с `No configured comparison material`. Копировать `.env*` туда не нужно: образы уже собраны, запустите из основной папки `node scripts/scan-release-images.mjs synyp-runtime:<SHA12> synyp-migrator:<SHA12> synyp-operator:<SHA12>`.

В строке образа `synyp-operator` будет `known system files: [ 'usr/lib/x86_64-linux-gnu/libgnutls.so.30.34.3' ]`. Так и должно быть: внутри этой библиотеки Debian лежат её собственные ключи для самопроверки. Проверка пропускает только этот файл и только с известным отпечатком SHA-256 (`KNOWN_SYSTEM_FILES` в `scripts/image-layer-scan.mjs`, решение владельца от 24 декабря 2026 года).

Если Debian обновит библиотеку, отпечаток изменится и сборка снова остановится с `PEM marker in …libgnutls…`. Не меняйте отпечаток наугад: сначала скачайте тот же пакет `libgnutls30` через `apt-get download` во временном контейнере (подпись Debian проверяет `apt`), сравните SHA-256 файла из пакета и из образа и только при совпадении обновите запись. Любая другая находка — остановка, образ не отправлять.

Сохраните образы и служебные файлы того же коммита в отдельную папку (не в папку проекта):

```powershell
$tag = (git rev-parse HEAD).Substring(0,12)
$out = "$env:USERPROFILE\synyp-release"
New-Item -ItemType Directory -Force $out
docker --context desktop-linux save -o "$out\synyp-images-$tag.tar" "synyp-runtime:$tag" "synyp-migrator:$tag" "synyp-operator:$tag"
git -c core.autocrlf=false archive --format=tar -o "$out\synyp-ops-$tag.tar" HEAD compose.production.yaml ops
scp "$out\synyp-images-$tag.tar" "$out\synyp-ops-$tag.tar" deploy@<IP СЕРВЕРА>:/tmp/
$tag
```

Последняя команда покажет `<SHA12>` — 12 символов, они нужны дальше.

Служебные файлы (`compose.production.yaml`, `ops/`) берите только через `git archive`, не копируйте из рабочей папки Windows: там у части файлов окончания строк CRLF, и скрипты `bash` на сервере сломаются.

### 5.2. Загрузка на сервер

```bash
sudo docker load -i /tmp/synyp-images-<SHA12>.tar
sudo docker image inspect --format '{{.Id}}' synyp-runtime:<SHA12> synyp-migrator:<SHA12> synyp-operator:<SHA12>
```

Отпечатки `sha256:` должны совпасть с записанными в 5.1. Если не совпали — не продолжайте.

```bash
sudo mkdir -p /opt/synyp
sudo tar -xf /tmp/synyp-ops-<SHA12>.tar -C /opt/synyp
sudo docker pull postgres:17-bookworm
sudo docker pull caddy:2-alpine
sudo docker image inspect --format '{{index .RepoDigests 0}}' postgres:17-bookworm caddy:2-alpine
rm /tmp/synyp-images-<SHA12>.tar /tmp/synyp-ops-<SHA12>.tar
```

Последняя `inspect` печатает две строки вида `postgres@sha256:...` и `caddy@sha256:...`. Запишите их в `compose.env` (раздел 6.3) как `POSTGRES_IMAGE` и `CADDY_IMAGE` — так сервер всегда запускает именно эти, проверенные версии, а не то, что окажется под меткой завтра.

Образ `synyp-operator` — инструменты администратора: создание администратора и MFA, финансовые подтверждения, очистка устаревших записей, напоминания. Сайт он не обслуживает и запускается только командами `dc run` из разделов 12–13.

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
sudo install -m 600 /opt/synyp/ops/release/operator.env.example /etc/synyp/operator.env
sudo install -m 600 /opt/synyp/ops/release/finance-admin.env.example /etc/synyp/finance-admin.env
sudo install -m 600 /opt/synyp/ops/release/backup.env.example /etc/synyp/backup.env
sudo install -m 600 /opt/synyp/ops/release/offsite.env.example /etc/synyp/offsite.env
sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/synyp/db-bootstrap.password'
```

Последняя команда создаёт пароль суперпользователя базы `synyp_dba`. Он действует только при первом создании базы. Сохраните его копию в менеджере паролей: `sudo cat /etc/synyp/db-bootstrap.password`.

### 6.2. Сгенерировать секреты

Выполните 8 раз и каждое значение сразу сохраните в менеджере паролей под своим именем:

```bash
openssl rand -hex 32
```

| Имя в менеджере паролей      | Куда идёт                                                       |
| ---------------------------- | --------------------------------------------------------------- |
| `AUTH_SECRET`                | `app.env`                                                       |
| `MFA_ENCRYPTION_KEY`         | `app.env`                                                       |
| `MAIL_ENCRYPTION_KEY`        | `app.env`                                                       |
| `MAIL_WORKER_SECRET`         | `app.env`                                                       |
| пароль `synyp_migrator`      | `migrator.env`, `operator.env` и команда `\password` (раздел 7) |
| пароль `synyp_runtime`       | `app.env` и команда `\password`                                 |
| пароль `synyp_backup`        | `backup.env` и команда `\password`                              |
| пароль `synyp_finance_admin` | только `finance-admin.env` и команда `\password`                |

`MFA_ENCRYPTION_KEY` и `MAIL_ENCRYPTION_KEY` **нельзя менять** после запуска: очередь писем станет нечитаемой. Потеря этих значений — тоже проблема, поэтому копия в менеджере паролей обязательна.

### 6.3. `/etc/synyp/compose.env`

```bash
sudo nano /etc/synyp/compose.env
```

```
SYNYP_IMAGE=synyp-runtime:<SHA12>
SYNYP_MIGRATOR_IMAGE=synyp-migrator:<SHA12>
SYNYP_OPERATOR_IMAGE=synyp-operator:<SHA12>
POSTGRES_IMAGE=<postgres@sha256:... ИЗ РАЗДЕЛА 5.2>
CADDY_IMAGE=<caddy@sha256:... ИЗ РАЗДЕЛА 5.2>
SYNYP_DOMAIN=synyp.kz
SYNYP_DATABASE=synyp
ACME_EMAIL=<АДРЕС ДЛЯ ПИСЕМ LET'S ENCRYPT>
APP_ENV_FILE=/etc/synyp/app.env
MIGRATOR_ENV_FILE=/etc/synyp/migrator.env
OPERATOR_ENV_FILE=/etc/synyp/operator.env
FINANCE_ADMIN_ENV_FILE=/etc/synyp/finance-admin.env
DB_BOOTSTRAP_FILE=/etc/synyp/db-bootstrap.password
BACKUP_ENV_FILE=/etc/synyp/backup.env
BACKUP_DIR=/var/lib/synyp/backup
BACKUP_PUBLIC_KEY=/etc/synyp/backup-public.asc
BACKUP_UID=1000
BACKUP_GID=1000
DB_MEMORY_LIMIT=1g
APP_MEMORY_LIMIT=1g
PROXY_MEMORY_LIMIT=256m
SYNYP_CADDYFILE=./ops/Caddyfile.preview
PREVIEW_USER=<ЛОГИН ДЛЯ ЗАКРЫТОГО ПРОСМОТРА>
PREVIEW_PASSWORD_HASH='<ХЕШ ПАРОЛЯ, РАЗДЕЛ 8>'
```

- Лимиты памяти рассчитаны на сервер с 4 ГБ; на большем сервере их можно поднять.
- `SYNYP_CADDYFILE` и `PREVIEW_*` — закрытый просмотр до публичного запуска (раздел 8). Хеш — в одинарных кавычках: в нём есть знаки `$`.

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
- `PRODUCTION_APPROVED=no` блокирует сайт: `/api/health` отвечает «не готов», и Caddy не стартует. Меняете на `yes` в разделе 8, вместе с закрытым просмотром — **[Решает владелец]**. После этого рубеж публичного запуска — переключение `SYNYP_CADDYFILE` с закрытого просмотра на `ops/Caddyfile` (раздел 8).
- `SUPPORT_EMAIL` — **[Решает владелец]** публичный адрес поддержки; показывается на `/help` и в сообщениях об ошибках. Если адреса пока нет — удалите строку целиком, на `/help` будет написано, что адрес не указан.
- `PLATFORM_BANK_PAYMENT_DETAILS` — **[Решает владелец]** реквизиты, которые преподаватели видят в «Платежах Synyp». Нужны до первой ведомости: наименование ИП, ИИН, банк, ИИК, БИК. Назначение платежа сюда не пишите — сайт сам показывает его с кодом для каждой ведомости. Если реквизитов пока нет — удалите строку целиком, иначе преподаватели увидят текст-заглушку из угловых скобок. Читается в `src/components/finance/page.tsx`.
- SMTP заполняется в разделе 9.
- `FINANCE_ADMIN_DATABASE_URL` и `MIGRATION_DATABASE_URL` сюда **не добавлять никогда**.

### 6.5. `/etc/synyp/migrator.env`

```bash
sudo nano /etc/synyp/migrator.env
```

```
MIGRATION_DATABASE_URL=postgresql://synyp_migrator:<ПАРОЛЬ synyp_migrator>@db:5432/synyp
```

В `/etc/synyp/operator.env` — та же строка `MIGRATION_DATABASE_URL` (её читает только служебный сервис `admin-tools`). В `/etc/synyp/finance-admin.env`:

```
FINANCE_ADMIN_DATABASE_URL=postgresql://synyp_finance_admin:<ПАРОЛЬ synyp_finance_admin>@db:5432/synyp
```

Этот адрес читает только сервис `finance-admin`; в `app.env` его нет и не будет.

`backup.env`, `offsite.env`, `monitor.env` и ключ резервных копий заполняются в разделах 10–11.

## 7. Первый запуск базы, роли и миграции

Этот порядок целиком отрепетирован командой `npm run db:rehearse-production`: одноразовый PostgreSQL 17 → роли → 27 миграций → права → резервная копия ролью `synyp_backup` → полное восстановление в другую базу → проверки прав (раздел «Что проверено»).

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
dc exec -T db psql -U synyp_dba -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/finance-admin-role.sql
```

- `new-database-roles.sql` создаёт `synyp_owner` (владелец объектов, без входа), `synyp_migrator` и `synyp_runtime` и даёт `synyp_owner` право создавать схемы — оно нужно миграции `202611090002` (схемы `synyp_admin`, `synyp_crypto`, расширение `pgcrypto`).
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

`backup-reader.sql` даёт роли копий только чтение, в том числе служебной схемы `synyp_admin` (без неё копия не создаётся). Как и права приложения, его повторяют после каждой миграции (раздел 14).

Не меняйте роли и права вручную сверх этих файлов: приложение при каждом подключении проверяет, что у `synyp_runtime` нет лишних прав, и откажется работать.

## 8. Запуск сайта и HTTPS

Перед этим шагом: DNS из раздела 2 уже указывает на сервер (`nslookup synyp.kz`), порты 80 и 443 открыты.

Сначала сайт запускается **закрытым**: настоящий адрес и сертификат, но каждый посетитель вводит логин и пароль, а поисковики страницы не индексируют (`ops/Caddyfile.preview`). Так вы спокойно проверите всё по разделу 16, создадите администратора и наполните справочники. Публичный запуск — в конце раздела.

1. Пароль для закрытого просмотра (придумайте его и сохраните в менеджере паролей):

   ```bash
   sudo docker run --rm -it caddy:2-alpine caddy hash-password
   ```

   Скопируйте строку `$2a$...` в `PREVIEW_PASSWORD_HASH='...'` в `/etc/synyp/compose.env` (в одинарных кавычках), логин — в `PREVIEW_USER`, и проверьте `SYNYP_CADDYFILE=./ops/Caddyfile.preview`.

2. **[Решает владелец]** Включить окружение production: `PRODUCTION_APPROVED=yes` в `/etc/synyp/app.env`. Это ваше подтверждение, что настройки из раздела 6 проверены; без него сайт не стартует (`src/modules/auth/settings.ts`). Пока стоит закрытый просмотр, сайт видят только те, кому вы дали пароль.

   ```bash
   sudo nano /etc/synyp/app.env
   dc up -d
   dc ps
   ```

Запустятся `avatars-init` (один раз выдаёт права на папку фото и завершается), `app`, `proxy`. Через 1–2 минуты у `db`, `app`, `proxy` должно быть `healthy`. Caddy сам получит сертификат Let's Encrypt (для `synyp.kz` и `www.synyp.kz`) и будет его продлевать.

Проверки:

```bash
curl -s https://synyp.kz/api/health
curl -sI http://synyp.kz | head -n 3
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://synyp.kz/api/internal/mail
sudo ss -tlnp
```

| Команда              | Правильный ответ                                             |
| -------------------- | ------------------------------------------------------------ |
| health               | `{"ready":true}` (проверка открыта и при закрытом просмотре) |
| `http://`            | `308 Permanent Redirect` на `https://synyp.kz/`              |
| `/api/internal/mail` | `404` — внутренний адрес закрыт снаружи                      |
| `ss -tlnp`           | Слушаются только 22, 80, 443. Порта 5432 быть не должно      |

Если что-то не так:

- `app` не `healthy` или health `{"ready":false}`: `dc logs --tail=100 app`. Строка `Readiness: ...` скажет причину (схема БД, права, настройки).
- Нет сертификата: `dc logs --tail=100 proxy`. Обычно DNS ещё не обновился или закрыт порт 80.

**Публичный запуск** — только когда отмечены все пункты раздела 16, включая решения владельца (юридическая проверка `/terms` и `/privacy`, почтовый сервис, бухгалтерия). `PRODUCTION_APPROVED=yes` к этому моменту уже стоит, поэтому настоящий рубеж — это шаг ниже. В `/etc/synyp/compose.env` поставьте `SYNYP_CADDYFILE=./ops/Caddyfile` (строки `PREVIEW_*` можно удалить) и выполните `dc up -d proxy`. Сайт откроется всем, а `www.synyp.kz` будет вести на `synyp.kz`.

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
sudo systemctl enable --now synyp-retention.timer
```

`synyp-retention.timer` раз в сутки удаляет истёкшие сессии, ссылки из писем, счётчики ограничений и старые письма очереди (`scripts/retention.ts`, сервис `tools`). Напоминания об отзывах (`synyp-reminders.timer`) **[Решает владелец]** включайте, когда решите их рассылать: `sudo systemctl enable --now synyp-reminders.timer`, и добавьте его в `MONITOR_TIMERS` (раздел 11), чтобы мониторинг заметил, если он остановится.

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

Если появилась ошибка `permission denied` — значит, после последней миграции не повторили `backup-reader.sql` (разделы 7.6 и 14).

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
BACKUP_KEEP_DAYS=30
```

Проверка полного цикла и включение таймера:

```bash
sudo systemctl start synyp-backup.service
sudo journalctl -u synyp-backup.service -n 30 --no-pager
sudo systemctl enable --now synyp-backup.timer
```

На сервере старые копии удаляет `ops/backup/prune.sh` — только после того, как новая пара дошла до второго хранилища: хранятся копии за `BACKUP_KEEP_DAYS` дней (по умолчанию 30), и семь последних — всегда. Во втором хранилище копии не удаляются (пользователь там не может удалять файлы); чистите их сами раз в несколько месяцев.

**[Решает владелец]** Как часто делать копии (сейчас раз в сутки — значит, при аварии можно потерять до суток данных) и сколько их хранить.

### 10.4. Проверка восстановления

Копия считается рабочей только после пробного восстановления. Делайте его на **своём компьютере** (там закрытый ключ), не на сервере. Скрипты `ops/backup/restore.sh` и `restore-avatars.sh` восстанавливают только в новую пустую базу с именем `synyp_restore_...` и в пустую папку — рабочую базу они не трогают.

> Тот же путь — копия ролью `synyp_backup` и восстановление — испытан командой `npm run db:rehearse-production` на синтетических данных. Проверку настоящей копии первый раз лучше провести вместе с разработчиком.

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

Эта проверка доказывает, что копию можно расшифровать и прочитать. Аварийное восстановление рабочего сайта — в разделе 15.

### 10.5. Без второго сервера: копии забирает компьютер владельца

Вместо раздела 10.3. Сервер только создаёт зашифрованные копии, а компьютер раз в день забирает новые, сверяет контрольные суммы и ставит на сервере метку `offsite-last-success`.

1. На сервере в `/etc/synyp/offsite.env` вместо `KZ_BACKUP_*`:

   ```
   BACKUP_DIR=/var/lib/synyp/backup
   BACKUP_PULL=yes
   BACKUP_KEEP_DAYS=30
   ```

   В `/etc/synyp/monitor.env` добавьте `MONITOR_OFFSITE_HOURS=72`: компьютер включён не всегда, тревога придёт, если копии не забирали трое суток.

2. Отдельный ключ только для копий: им нельзя войти на сервер, он умеет лишь показать список копий, отдать копию и поставить метку (`ops/backup/pull-gate.sh`). На компьютере:

   ```powershell
   ssh-keygen -t ed25519 -C synyp-backup-pull -f $env:USERPROFILE\.ssh\synyp_backup_pull
   ```

   Пароль оставьте пустым: задание работает без человека. На сервере:

   ```bash
   sudo install -m 755 -o root -g root /opt/synyp/ops/backup/pull-gate.sh /usr/local/sbin/synyp-backup-gate
   nano ~/.ssh/authorized_keys
   ```

   Добавьте одной строкой `restrict,command="/usr/local/sbin/synyp-backup-gate" ` и содержимое `synyp_backup_pull.pub`. После обновления `ops/backup/pull-gate.sh` повторите команду `install`.

   Основной ключ сервера защитите паролем: `ssh-keygen -p -f <файл ключа>`.

3. На компьютере (Windows) — задание планировщика раз в день с `scripts/pull-backups.ps1` (`-Server`, `-KeyFile`, `-KnownHosts`, `-Target`; `StartWhenAvailable`, чтобы пропущенный запуск выполнился при включении). Журнал — `pull.log` в папке копий.

- Копии на компьютере остаются зашифрованными. Закрытый ключ защищён паролем; его экспорт храните ещё в одном месте, не только на этом компьютере.
- Копии старше 30 дней скрипт удаляет сам, семь последних пар оставляет всегда. Если копии не забирали неделю, сервер старые не удаляет.
- Если компьютер долго выключен, копии есть только на сервере: при его поломке потеряются все дни после последнего забора.

## 11. Мониторинг

`ops/monitor/check.sh` каждые 5 минут проверяет:

- здоровье контейнеров `db`, `app`, `proxy` и ответ `https://synyp.kz/api/health`;
- срок сертификата (тревога, если меньше 14 дней) и заполнение диска (тревога от 85 %);
- процессор: тревога, если за последние полчаса он в среднем занят на 60 % и больше (`MONITOR_CPU_LIMIT`). Обычно сайту хватает нескольких процентов; долгая нагрузка — признак майнера или зависшей программы;
- правило, по которому приложение выходит только к почтовому серверу (раздел 3.6);
- упавшие задания systemd `synyp-*`: копия, почта, напоминания, очистка. Задание считается упавшим до следующего удачного запуска;
- остановленные и выключенные таймеры: остановленный таймер своё задание больше не запускает, а выключенный (или включённый только до перезагрузки, `enable --runtime`) не стартует после перезагрузки сервера — сами по себе такие задания упавшими не выглядят. Для замаскированного таймера тревога подсказывает `systemctl unmask`. Проверяются `synyp-backup.timer`, `synyp-egress.timer`, `synyp-mail.timer` и `synyp-retention.timer`; если включите напоминания об отзывах, впишите в `/etc/synyp/monitor.env` все пять: `MONITOR_TIMERS=synyp-backup.timer synyp-egress.timer synyp-mail.timer synyp-retention.timer synyp-reminders.timer`;
- свежесть резервных копий на сервере (не старше 26 часов);
- свежесть копии во втором хранилище. После каждой удачной отправки `ops/backup/scheduled.sh` обновляет файл-метку `/var/lib/synyp/backup/offsite-last-success` (в нём только время и имена архивов). Тревога, если метки нет или она старше 26 часов.

Тревоги приходят без спама (`ops/monitor/notify.sh`):

- сообщение «ошибка» — когда ошибка появилась; «ошибки изменились» — когда добавилась новая или часть исправлена;
- новая ошибка сообщается, когда она держится `MONITOR_CONFIRM_RUNS` проверок подряд (по умолчанию 2, то есть через 5–10 минут; `1` — сразу): перезапуск приложения при выкладке или один медленный ответ тревоги не дают;
- та же ошибка не исправлена — напоминание раз в `MONITOR_REPEAT_HOURS` часов (по умолчанию 6; `0` — без напоминаний). Меняющиеся числа (процент диска, дни сертификата) новой тревогой не считаются;
- всё снова в порядке — сообщение «восстановлено».

Что уже отправлено, записано в `/var/lib/synyp/monitor/state`. Если сообщение не ушло (нет сети, Telegram недоступен), попытка повторится через 5 минут. Если сам файл состояния записать нельзя (диск полон), сообщение всё равно уйдёт с пометкой об этом и будет повторяться при каждой проверке. Проверки `docker` и сертификата ограничены 30 секундами, весь запуск — 4 минутами (`TimeoutStartSec`), чтобы зависшая команда не остановила мониторинг.

### 11.1. Включить проверки

```bash
sudo nano /etc/synyp/monitor.env
```

```
SYNYP_DOMAIN=synyp.kz
BACKUP_DIR=/var/lib/synyp/backup
```

Остальные строки файла (из `ops/release/monitor.env.example`) заполняются в 11.2 и 11.3.

```bash
sudo systemctl start synyp-monitor.service
sudo journalctl -u synyp-monitor.service -n 20 --no-pager
sudo systemctl enable --now synyp-monitor.timer
```

Должно быть `synyp monitor: all checks passed`. Пока резервные копии не настроены, проверки копий будут ругаться — это ожидаемо. Метка второго хранилища появится после первого удачного запуска `synyp-backup.service`.

### 11.2. Тревоги в Telegram

Без этой настройки ошибки пишутся только в журнал сервера, и вы их не увидите.

1. В Telegram откройте `@BotFather` (официальный бот Telegram с синей галочкой), отправьте `/newbot`, задайте имя и адрес бота (адрес кончается на `bot`). BotFather пришлёт токен вида `123456789:AA...`. Токен — секрет: сохраните его в менеджере паролей, не пересылайте и не кладите в git.
2. Найдите своего бота по адресу и нажмите «Start» (или отправьте ему любое сообщение) — без этого бот не может вам писать.
3. Впишите токен и команду отправки в `/etc/synyp/monitor.env`:

   ```bash
   sudo nano /etc/synyp/monitor.env
   ```

   ```
   MONITOR_ALERT_COMMAND=bash /opt/synyp/ops/monitor/alert-telegram.sh
   TELEGRAM_BOT_TOKEN=<ТОКЕН ИЗ ШАГА 1>
   ```

4. Узнайте номер чата (chat id) — скрипт сам спросит Telegram, кто писал боту:

   ```bash
   sudo bash /opt/synyp/ops/monitor/alert-telegram.sh --chats
   ```

   Покажет одно или несколько чисел. Если вы писали боту один, число одно — впишите его строкой `TELEGRAM_CHAT_ID=<ЧИСЛО>` в тот же файл. Если «no messages yet» — повторите шаг 2 и команду.

5. Проверьте права и отправьте тестовое сообщение:

   ```bash
   sudo stat -c '%a %U' /etc/synyp/monitor.env
   echo "Synyp synyp.kz: проверка тревоги" | sudo bash /opt/synyp/ops/monitor/alert-telegram.sh && echo sent
   ```

   Должно быть `600 root`, затем `sent`, и сообщение приходит в Telegram. Скрипт отказывается работать, если файл открыт другим пользователям.

6. Проверка всей цепочки «ошибка → восстановлено» (во временной папке, рабочее состояние не трогается):

   ```bash
   printf 'test\tпроверка цепочки тревог\n' | sudo env SYNYP_DOMAIN=synyp.kz MONITOR_STATE_DIR=/tmp/synyp-monitor-test MONITOR_ALERT_COMMAND='bash /opt/synyp/ops/monitor/alert-telegram.sh' bash /opt/synyp/ops/monitor/notify.sh
   printf '' | sudo env SYNYP_DOMAIN=synyp.kz MONITOR_STATE_DIR=/tmp/synyp-monitor-test MONITOR_ALERT_COMMAND='bash /opt/synyp/ops/monitor/alert-telegram.sh' bash /opt/synyp/ops/monitor/notify.sh
   sudo rmdir /tmp/synyp-monitor-test
   ```

   Придут два сообщения: «Synyp synyp.kz: ошибка» и «Synyp synyp.kz: восстановлено».

Токен и chat id читаются только из `/etc/synyp/monitor.env`. Скрипт передаёт их `curl` через стандартный ввод, поэтому их нет в списке процессов (`ps`), а в сообщениях об ошибках токен заменён на `<token>`.

### 11.3. Запасной канал — письмо (необязательно)

Подходит, только если почта сайта уже согласована и включена (раздел 9): скрипт берёт настройки `SMTP_*` из `/etc/synyp/app.env` и отказывается работать без `SMTP_MODE=approved-tls` и `SMTP_PROVIDER_APPROVED=yes`. Письмо уходит, только если Telegram не сработал. Новых программ не нужно — письмо отправляет тот же `curl`.

```
MONITOR_ALERT_FALLBACK_COMMAND=bash /opt/synyp/ops/monitor/alert-mail.sh
MONITOR_MAIL_TO=<ВАШ АДРЕС>
```

```bash
echo "Synyp synyp.kz: проверка письма" | sudo bash /opt/synyp/ops/monitor/alert-mail.sh && echo sent
```

Можно обойтись и без Telegram: тогда `alert-mail.sh` указывают в `MONITOR_ALERT_COMMAND` (так на synyp.kz с 25 декабря 2026 года).

Проверьте, что письмо не попало в спам. Если почтовый сервис недоступен, запасной канал тоже не сработает — основным остаётся Telegram.

### 11.4. Если сервер недоступен целиком

**[Решает владелец]** Выключенный сервер сам тревогу не пошлёт: для этого подойдёт бесплатный внешний сервис проверки доступности (например, UptimeRobot или Better Stack), который раз в 5 минут открывает `https://synyp.kz/api/health`.

### 11.5. Следующий шаг: доля ответов 5xx

Сейчас не считается: Caddy (`ops/Caddyfile`) не ведёт журнал запросов и не отдаёт метрики, а приложение не пишет строку на каждый запрос. Чтобы считать долю ответов 5xx, нужно включить в Caddy журнал запросов (директива `log`) или метрики (глобальная опция `metrics`) и добавить подсчёт в `check.sh`. **[Решает владелец]** Журнал запросов хранит IP-адреса посетителей — это персональные данные, нужен срок хранения.

### 11.6. Проверка скриптов без сервера

`bash ops/monitor/selftest.sh` из папки проекта (Git Bash на Windows или Linux). Тест подставляет поддельные `curl`, `docker`, `systemctl`, `df` и `openssl`, ничего не отправляет в сеть и проверяет: тревогу, тишину при повторе, напоминание, «восстановлено», запасной канал, повтор недоставленного сообщения, упавшие задания, метку второго хранилища, отсутствие токена и пароля в аргументах `curl` и в сообщениях об ошибках. В конце — `ops/monitor selftest: N passed, 0 failed`.

## 12. Администратор с MFA

Правила проекта: роль `ADMIN`, пароль и второй фактор администратора меняет только оператор командами `npm run admin:bootstrap` и `npm run admin:operator`. Обходов MFA нет и не будет.

На сервере эти команды запускаются в служебном контейнере `admin-tools` (образ `synyp-operator`): он видит базу во внутренней сети Docker, порт 5432 наружу не открывается. Подключение — ролью `synyp_migrator` из `/etc/synyp/operator.env`. `synyp` — имя базы production; без `--confirm-database=synyp` команды откажутся работать.

Администратора создают после включения окружения (раздел 8, `PRODUCTION_APPROVED=yes`) и почты (раздел 9): скрипт ставит в очередь письмо для подтверждения email.

1. Создать администратора. Скрипт спросит email и пароль (не меньше 12 символов, ввод скрыт):

   ```bash
   cd /opt/synyp
   dc run --rm admin-tools scripts/bootstrap-admin.ts --confirm-database=synyp
   ```

2. Подтвердить email: откройте `https://synyp.kz/resend-verification`, введите адрес администратора, перейдите по ссылке из письма.
3. Настроить второй фактор:

   ```bash
   dc run --rm admin-tools scripts/admin-operator.ts enroll-mfa --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp
   ```

   Команда один раз покажет ключ, ссылку для приложения-аутентификатора (Google Authenticator, Aegis и т. п.) и **10 резервных кодов**. Добавьте ключ в приложение, коды запишите на бумагу или в менеджер паролей и очистите экран (`clear`). Повторно их не показать.

4. Проверка: `dc run --rm admin-tools scripts/admin-operator.ts status --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp` → «Роль ADMIN; второй фактор настроен».
5. Войдите на `https://synyp.kz/login`, введите код из приложения. Проверьте вход одним резервным кодом (он после этого сгорит — у вас останется 9).

**[Решает владелец]** Кто ещё будет администратором и кто хранит резервные коды. При потере телефона и всех кодов: `dc run --rm admin-tools scripts/admin-operator.ts reset-mfa --email=... --confirm-database=synyp`, затем снова `enroll-mfa`.

После входа заполните справочники (города, категории, предметы) в кабинете администратора: новая база пустая. Данные из локальной базы `toptap_dev` сами не переносятся — **[Решает владелец]** нужен ли перенос; это отдельная задача для разработчика.

### 12.1. Удаление аккаунтов и данных гостей

Политика обещает удалить данные за 30 дней. Раз в неделю: в панели «Запросы удаления» примите запрос в обработку, затем на сервере:

```bash
cd /opt/synyp
dc run --rm admin-tools scripts/erase-user.ts --confirm-database=synyp                                   # список, сроки, что мешает
dc run --rm admin-tools scripts/erase-user.ts account --request=<НОМЕР ЗАПРОСА> --confirm-database=synyp
dc run --rm admin-tools scripts/erase-user.ts guest --confirm-database=synyp                             # спросит телефон из заявки
```

- Действие необратимо: команда показывает, что удаляется, и просит ввести `DELETE`.
- Родитель: заявки и участие отменяются, отзывы удаляются. Преподаватель удаляется только после завершения участия учеников и оплаты комиссии; его профиль, фото и тексты групп исчезают.
- Остаются финансовые записи, журнал действий и номера записей без имени, телефона и email.
- Запишите номер выполненного запроса и дату вне сервера. После восстановления из более ранней копии удаление нужно повторить.
- Во втором хранилище копии сами не удаляются: удаляйте старше 30 дней вручную, иначе данные останутся там.

## 13. Финансовый инструмент администратора

Решения по декларациям, банковским поступлениям, отмене ведомостей, пересмотру первой недели и выпуск ведомостей подтверждает только финансовый инструмент с кодом TOTP администратора. Панель на сайте только создаёт запросы.

- Роль `synyp_finance_admin` и её пароль созданы в разделе 7; адрес подключения — только в `/etc/synyp/finance-admin.env`, его читает один сервис `finance-admin`. В `app.env` его нет.
- Запуск на сервере (один код TOTP на все решения):

  ```bash
  cd /opt/synyp
  dc run --rm finance-admin scripts/finance-admin.ts all --email=<EMAIL АДМИНИСТРАТОРА> --confirm-database=synyp
  ```

- Файл `.env.finance-admin.local` на вашем компьютере указывает на локальную `toptap_dev` — для production он не нужен, не меняйте его.
- Поступление находите по коду из назначения платежа: `/admin/finance`, поле «Код ведомости».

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

5. В `/etc/synyp/compose.env` замените три тега `<СТАРЫЙ SHA12>` (`SYNYP_IMAGE`, `SYNYP_MIGRATOR_IMAGE`, `SYNYP_OPERATOR_IMAGE`) на `<НОВЫЙ SHA12>` (`sudo nano /etc/synyp/compose.env`).
6. Миграции и права (если новых миграций нет, команды просто ничего не изменят):

   ```bash
   cd /opt/synyp
   dc stop app
   dc run --rm migrator
   dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/runtime-grants.sql
   dc exec -T db psql -U synyp_migrator -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/finance-admin-grants.sql
   dc exec -T db psql -U synyp_dba -d synyp -1 -v ON_ERROR_STOP=1 < ops/postgres/backup-reader.sql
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
- восстановление базы из копии, сделанной в шаге 4 раздела 14 (ниже). При этом пропадут все изменения после копии.

**Аварийное восстановление рабочей базы из копии** (`ops/backup/restore-full.sh`). Копия разворачивается в **новую** базу рядом со старой — старую ничто не удаляет, к ней можно вернуться. Скрипт проверяет контрольную сумму, создаёт базу с теми же владельцами и правами и печатает контрольную сводку.

1. Остановите сайт: `dc stop app`.
2. Положите пару файлов копии (`.dump.gpg` и `.sha256`) в `/var/lib/synyp/restore` на сервере, а экспорт закрытого GPG-ключа — **временно** туда же, как `key.asc`. Подготовьте папку (сервис копий работает от пользователя 1000):

   ```bash
   sudo chown -R 1000:1000 /var/lib/synyp/restore && sudo chmod 700 /var/lib/synyp/restore
   sudo install -m 400 -o 1000 -g 1000 /etc/synyp/db-bootstrap.password /var/lib/synyp/restore/dba.password
   ```

3. Восстановите в новую базу, например `synyp_restored_<ДАТА>`:

   ```bash
   cd /opt/synyp
   dc run --rm --no-deps --entrypoint bash \
     -v /var/lib/synyp/restore:/restore -v /opt/synyp/ops:/ops:ro \
     -e PGHOST=db -e PGUSER=synyp_dba backup
   ```

   Откроется оболочка внутри контейнера. В ней:

   ```bash
   export GNUPGHOME=/tmp/k GPG_TTY=$(tty) PGPASSWORD="$(cat /restore/dba.password)"
   mkdir -m 700 $GNUPGHOME && gpg --import /restore/key.asc
   gpg --pinentry-mode loopback --decrypt /restore/<ФАЙЛ>.dump.gpg > /dev/null
   bash /ops/backup/restore-full.sh /restore/<ФАЙЛ>.dump.gpg synyp_restored_<ДАТА>
   exit
   ```

   Третья команда один раз спросит пароль GPG-ключа и запомнит его на несколько минут — дальше скрипт расшифрует копию сам. Пароль базы берётся из файла и не попадает в журналы команд. Сразу после выхода удалите ключ и пароль:

   ```bash
   sudo shred -u /var/lib/synyp/restore/key.asc /var/lib/synyp/restore/dba.password
   ```

4. Переключите сайт на новую базу: в `compose.env` — `SYNYP_DATABASE=synyp_restored_<ДАТА>`; в `app.env`, `migrator.env`, `operator.env`, `finance-admin.env` замените `/synyp` в конце адреса на `/synyp_restored_<ДАТА>`. Затем `dc up -d` и проверка `/api/health`. Фото восстанавливаются отдельно: `ops/backup/restore-avatars.sh`.
5. Старую базу `synyp` удаляйте только через несколько дней и только после решения владельца.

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
- [ ] `synyp-backup.timer` и `synyp-monitor.timer` включены; проверка мониторинга проходит (`synyp monitor: all checks passed`), метка `offsite-last-success` обновилась после копии.
- [ ] Тревоги в Telegram: токен бота и chat id в `/etc/synyp/monitor.env` (права `600`), тестовое сообщение пришло, проверка цепочки «ошибка → восстановлено» прошла (раздел 11.2); копия токена — в менеджере паролей.
- [ ] Запасной канал письмом (если почта согласована) — тестовое письмо пришло и не в спаме; внешний сервис проверки доступности — решено, нужен ли (раздел 11.4).

**Решения владельца** (из `docs/PRODUCTION_READINESS_CHECKLIST.md` и `docs/STATUS.md`)

- [ ] В `/terms` и `/privacy` внесены реквизиты оператора и почтовый сервис, закрыт список «До запуска не хватает» в `docs/LEGAL_AND_TAXES.md`.
- [ ] Почтовый сервис и место хранения данных согласованы.
- [ ] Учёт комиссии согласован с бухгалтером (комиссия действует с первого ученика).
- [ ] Принято решение открыть сайт всем: `SYNYP_CADDYFILE=./ops/Caddyfile` (раздел 8).

## Что проверено и что нет

Проверено командой `npm run db:rehearse-production` (у владельца на Windows, 1 декабря 2026 года) на одноразовом PostgreSQL 17 с синтетическими данными: роли новой базы, все 27 миграций, права приложения, финансового инструмента и копий, копия ролью `synyp_backup` (`ops/backup/create.sh`, база и фото), полное восстановление `ops/backup/restore-full.sh` в другую базу с совпадением всех таблиц, владельцев и прав, инструменты образа `synyp-operator` против восстановленной базы.

Не проверено на настоящем сервере:

- вход в `psql` внутри контейнера без пароля (`dc exec ... psql -U ...`) — стандартная настройка образа `postgres:17-bookworm`, тот же приём использует `scripts/migrate-main-database.mjs`;
- получение сертификата, закрытый просмотр Caddy и переадресация `www`;
- systemd-таймеры и отправка копий во второе хранилище;
- реальная отправка тревог в Telegram и письмом. Логика тревог, упавшие задания, метка второго хранилища и сокрытие токена проверены `bash ops/monitor/selftest.sh` с поддельными `curl` и `systemctl` (4 декабря 2026 года, Git Bash и `ubuntu:24.04` без сети); настоящий `curl` проверен только против локальной заглушки на `127.0.0.1`;
- команда аварийного восстановления из раздела 15 целиком (сам скрипт испытан репетицией);
- размер сервера и лимиты памяти — оценка по файлу compose.

# Архитектура и проект PostgreSQL / Prisma

> **Исторический документ.** Проект архитектуры и схемы этапа 1 (2–4 ноября 2026 года), сохранён без изменений при обновлении [ARCHITECTURE.md](ARCHITECTURE.md) 7 ноября 2026 года. Названия сущностей, описание комиссии и инфраструктуры не совпадают с фактической схемой `prisma/schema.prisma` и действующими [бизнес-правилами](../BUSINESS_RULES.md).

Это проект полной схемы MVP. Фактическая схема и миграции этапов 2–5 находятся в prisma/schema.prisma и prisma/migrations; авторизация описана в PHASE_2.md, каталог — в PHASE_3.md, кабинет преподавателя — в PHASE_4.md, заявки и операции Enrollment — в PHASE_5.md. Администрирование реализовано на существующей схеме в модуле admin; решения и причины сохраняются атомарно в AuditEvent. Реализация и ограничения — PHASE_6_REPORT.md. Финансовые транзакции выполняются в модуле finance. Схема, миграции и ограничения этапа 7 описаны в PHASE_7_REPORT.md. Фактическое удаление ожидает утверждения правил хранения. Application хранит согласованную редакцию, версию согласия на контакты и решение; EnrollmentEvent — историю участия, CommissionPolicy — исходные условия для новых постоянных связей.

## Модульный монолит

Next.js App Router / React → Server Actions или Route Handlers → доменные сервисы → Prisma → PostgreSQL. Публичные DTO отделены от приватных моделей. Проверки Zod на границах, авторизация и объектные права внутри серверных сервисов. Клиент не задаёт доверенные role, ownerId, статус оплаты или итог комиссии. Финансовый алгоритм — чистая функция целочисленных данных; запись результатов — транзакционный сервис.

На этапе 2 выбран Better Auth с закрытой серверной обёрткой: Argon2id, подтверждение email, отзыв сессий, HTTP-only cookies, защита от CSRF, одноразовые хешированные reset/verification tokens, throttling и защита от перечисления аккаунтов. Production требует TOTP для администратора. Интеграционные тесты Vitest используют настоящий PostgreSQL; HTTP-тесты проверяют Next.js production build на loopback. Автоматизированный браузерный регрессионный набор остаётся задачей этапа 8.

## Сущности

| Сущности                                                             | Назначение / ограничения                                                                                                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| User, AccountSession, VerificationToken, PasswordResetToken          | UUID; нормализованный уникальный email; ровно одна роль; серверный отзыв сессий                                                                        |
| ConsentRecord, AccountDeletionRequest, AdminMfaCredential            | Версия политики, цель и время согласия; процесс удаления; зашифрованный TOTP и хеши recovery codes                                                     |
| TeacherProfile, TeacherProfileRevision                               | Приватные контакты отдельно от одобренного публичного профиля                                                                                          |
| Category, Subject, City, EducationLevel, ExamType                    | Расширяемые справочники, slug и индексы; уровень и экзамен не обязательны для каждой группы                                                            |
| Group                                                                | Владелец, состояние набора, текущая одобренная редакция, вместимость, внешние занятые места                                                            |
| GroupRevision, GroupSchedule                                         | Одобренный снимок названия, описания, цены, предмета, языка, формата, места и расписания; черновая редакция не публична                                |
| Application                                                          | Родитель, группа, уровень, решение, время; частичная уникальность активной заявки                                                                      |
| ParentGroupRelationship                                              | UNIQUE(parentId, groupId); долговечная единица комиссии; снимок rateBps и qualifyingMonthLimit при первом зачислении                                   |
| Enrollment                                                           | Связь, заявка, даты участия и состояния; много зачислений на одну связь, максимум одно активное                                                        |
| TuitionLedgerEvent, DeclarationReview                                | Ссылка на зачисление и связь, month DATE (первое число), amountTiyn BIGINT, тип, идемпотентность, причина/ссылка коррекции; отдельные решения проверки |
| CommissionCalculationRun, CommissionAllocation, CommissionAdjustment | Версии вычисления и распределения по связи/месяцу; дельты к ранее учтённому результату                                                                 |
| CommissionStatement, CommissionStatementLine, StatementStatusEvent   | UNIQUE(teacherId, billingMonth); строки содержат неизменяемые суммы, ставки, месяцы и ссылки на расчёт/корректировку                                   |
| TeacherPlatformPaymentReport, PlatformReceipt, ReceiptAllocation     | Заявление о переводе отдельно от подтверждённого поступления и его зачёта                                                                              |
| TeacherCreditEntry, CreditAllocation                                 | Неизменяемое происхождение кредита, атомарное распределение без двойного использования                                                                 |
| ModerationDecision, AdminAuditLog                                    | Кто, что, когда, причина; минимум персональных данных в payload                                                                                        |
| Notification, OutboxMessage, AppSetting                              | Уведомления, надёжная отправка почты, версионируемые настройки                                                                                         |

Денежные значения BIGINT ↔ bigint, сериализация строками. Ставка INTEGER в диапазоне 0…10000 bps; число комиссионных месяцев — положительное целое. Суммы событий положительные, знак определяется типом. Месяц услуги явно хранится независимо от occurredAt/createdAt. Моменты времени — timestamptz UTC; местное расписание — день недели, время и IANA timezone группы.

## ER-диаграмма основных связей

```mermaid
erDiagram
    User ||--o| TeacherProfile : owns
    User ||--o{ ConsentRecord : grants
    User ||--o{ Group : teaches
    Group ||--o{ GroupRevision : versions
    GroupRevision ||--o{ GroupSchedule : schedules
    Subject ||--o{ GroupRevision : classifies
    Category ||--o{ Subject : contains
    City o|--o{ GroupRevision : locates
    User ||--o{ Application : submits
    Group ||--o{ Application : receives
    User ||--o{ ParentGroupRelationship : participates
    Group ||--o{ ParentGroupRelationship : retains
    ParentGroupRelationship ||--o{ Enrollment : includes
    Application ||--o| Enrollment : creates
    Enrollment ||--o{ TuitionLedgerEvent : attributes
    TuitionLedgerEvent ||--o{ DeclarationReview : reviewed
    ParentGroupRelationship ||--o{ CommissionAllocation : accrues
    CommissionAllocation ||--o{ CommissionAdjustment : adjusts
    User ||--o{ CommissionStatement : owes
    CommissionStatement ||--o{ CommissionStatementLine : contains
    CommissionStatement ||--o{ TeacherPlatformPaymentReport : reported
    TeacherPlatformPaymentReport ||--o| PlatformReceipt : confirmed
    PlatformReceipt ||--o{ ReceiptAllocation : allocates
    CommissionStatement ||--o{ ReceiptAllocation : settles
    User ||--o{ TeacherCreditEntry : credited
    TeacherCreditEntry ||--o{ CreditAllocation : consumes
    CommissionStatement ||--o{ CreditAllocation : offsets
```

## Транзакции, индексы и ограничения

- Принятие заявки блокирует Group, заново проверяет владельца, публикацию, состояние заявки и вместимость с внешними местами, создаёт/находит постоянную связь и зачисление. Все операции, меняющие занятость, берут ту же блокировку. Уникальные ограничения страхуют двойные запросы.
- Частичные уникальные индексы для активных заявок/зачислений; SQL CHECK для вместимости и внешних мест. Межстрочная сумма занятости проверяется транзакцией, а не невозможным простым CHECK.
- Финансовая операция блокирует связь родитель/группа; ключ идемпотентности уникален в области пользователя и операции, с проверкой совпадения payload. Повтор с изменённым содержимым отклоняется.
- Выпуск ведомости блокирует расчётную область преподавателя и кредитовый баланс. Проверяет актуальность административных review, учитывает только ещё не выставленные дельты, фиксирует строки, номер и кредит в одной транзакции. Параллельные платежи/возвраты используют согласованный порядок блокировок; конфликты повторяются ограниченно.
- Ledger append-only: отдельные права DB migration user и runtime user; для финансовых событий запрет UPDATE/DELETE. Неизменяемость выпущенных строк дополнительно обеспечивается ограничениями/триггерами. Исправления — новые события.
- FK финансовых записей: RESTRICT, без каскадного удаления пользователей и групп. При обработке удаления аккаунта персональные поля отделяются/анонимизируются в рамках согласованной политики, стабильные связи сохраняются.
- Индексы: owner/status, publishedAt/id, subject/city/format/price, parent/status, group/status, relationship/serviceMonth, teacher/billingMonth, actor/createdAt. Начальный поиск в PostgreSQL; сторонний поисковый SaaS не нужен.
- Публичные запросы используют только указатель на одобренную редакцию. Приватные ответы не кешируются в общем кеше. Скрытие в UI или noindex не заменяет права доступа.

## Инфраструктура

На этапе 1 Docker запускает Next.js dev и изолированный PostgreSQL с томом; приложение к БД ещё не подключено. На этапе 9 планируется Казахстанский Linux VPS: Caddy (единственные публичные порты) → приложение → PostgreSQL, приватные файлы и логи, отдельное Казахстанское хранилище резервных копий. Никакого deployment сейчас.

SMTP и очередь outbox появятся на этапе 2, локальная почта — через перехватчик. Redis, Kubernetes, платёжный шлюз и облачная аналитика не требуются. Настройки банковских реквизитов — только данные юридического лица через защищённую конфигурацию, реальные значения отсутствуют.

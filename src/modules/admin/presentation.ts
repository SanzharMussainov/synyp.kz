import { msg } from "@/i18n/core";

// Подписи кабинета администратора вместо кодов базы. Переводятся при выводе:
// t(auditText(action)) (docs/I18N.md, п. 3).

export const formatText = {
  ONLINE: msg("Онлайн"),
  OFFLINE: msg("Офлайн"),
};
export const deletionText = {
  PENDING: msg("Ждёт решения"),
  PROCESSING: msg("Принят в обработку"),
  COMPLETED: msg("Данные удалены"),
  REJECTED: msg("Запрос отклонён"),
};
/** Виды данных, для которых задаётся срок хранения (RetentionPolicy.key). */
export const policyText: Record<string, string> = {
  ACCOUNT: msg("Аккаунты"),
  CONSENT: msg("Согласия"),
  AUDIT: msg("Журнал аудита"),
  FINANCIAL: msg("Финансовые записи"),
  BACKUP: msg("Резервные копии"),
};
/**
 * Начало кода действия (AuditEvent.action) → подпись. К части кодов сайт дописывает
 * причину или идентификатор, поэтому сравнивается начало; берётся самое длинное.
 */
const auditLabels: Record<string, string> = {
  ADMIN_BOOTSTRAPPED: msg("Создан первый администратор"),
  ADMIN_PASSWORD_SET_BY_OPERATOR: msg("Изменён пароль администратора"),
  ADMIN_MFA_ENROLLED_BY_OPERATOR: msg("Подключены коды администратора"),
  ADMIN_MFA_RESET_BY_OPERATOR: msg("Коды администратора сброшены"),
  ADMIN_MFA_VERIFIED: msg("Администратор подтвердил вход кодом"),
  ADMIN_MFA_RECOVERY_USED: msg("Использован резервный код"),
  ADMIN_MFA_FAILED: msg("Введён неверный код администратора"),
  FINANCE_CONFIRM_MFA_FAILED: msg("Неверный код при подтверждении финансов"),
  VERIFY_EMAIL: msg("Подтверждён email"),
  RESET_PASSWORD: msg("Пароль изменён по ссылке из письма"),
  PROFILE_UPDATED: msg("Изменён профиль"),
  DELETION_REQUESTED: msg("Запрошено удаление аккаунта"),
  USER_DATA_ERASED: msg("Личные данные удалены"),
  CONTRIBUTION_: msg("Действие с фото или отзывом"),
  CONTRIBUTION_UPLOAD: msg("Загружено фото"),
  CONTRIBUTION_REVIEW: msg("Отправлен отзыв"),
  CONTRIBUTION_REPLY: msg("Отправлен ответ на отзыв"),
  CONTRIBUTION_APPROVE: msg("Одобрено фото, отзыв или ответ"),
  CONTRIBUTION_REJECT: msg("Отклонено фото, отзыв или ответ"),
  CONTRIBUTION_HIDE: msg("Скрыто фото, отзыв или ответ"),
  CONTRIBUTION_REMOVE: msg("Удалено фото"),
  CONTRIBUTION_COMPLAINT_RESOLVED: msg("Рассмотрена жалоба на отзыв"),
  LESSON_CONCERN_RESOLVED: msg("Рассмотрено сообщение о занятии"),
  "admin.review.group.approve": msg("Группа одобрена"),
  "admin.review.group.reject": msg("Группа отклонена"),
  "admin.review.profile.approve": msg("Профиль преподавателя одобрен"),
  "admin.review.profile.reject": msg("Профиль преподавателя отклонён"),
  "admin.user-status.true": msg("Пользователь заблокирован"),
  "admin.user-status.false": msg("Пользователь разблокирован"),
  "admin.deletion.PROCESSING": msg("Запрос удаления принят в обработку"),
  "admin.deletion.REJECTED": msg("Запрос удаления отклонён"),
  "admin.deletion.PENDING": msg("Запрос удаления возвращён на рассмотрение"),
  "admin.level-suggestion.approve": msg("Предложенный уровень одобрен"),
  "admin.level-suggestion.reject": msg("Предложенный уровень отклонён"),
  "admin.taxonomy-save": msg("Сохранена запись справочника"),
  "admin.taxonomy-delete": msg("Удалена запись справочника"),
  "admin.seed-taxonomies": msg("Заполнены базовые справочники"),
  "application.apply": msg("Подана заявка"),
  "application.approve": msg("Заявка одобрена"),
  "application.reject": msg("Заявка отклонена"),
  "application.cancel-pending": msg("Заявка отменена"),
  "application.request-cancellation": msg("Запрошена отмена участия"),
  "application.confirm-cancellation": msg("Отмена участия подтверждена"),
  "application.complete": msg("Участие завершено"),
  "application.first-lesson-planned": msg("Назначено первое занятие"),
  "teaching.create": msg("Создана группа"),
  "teaching.save": msg("Сохранена группа"),
  "teaching.submit": msg("Группа отправлена на проверку"),
  "teaching.pause": msg("Набор приостановлен"),
  "teaching.resume": msg("Набор возобновлён"),
  "teaching.archive": msg("Группа перенесена в архив"),
  "teaching.seats": msg("Изменено число мест"),
  "teaching.profile-save": msg("Сохранён профиль преподавателя"),
  "teaching.profile-submit": msg("Профиль отправлен на проверку"),
  "teaching.suggest-level": msg("Предложен новый уровень"),
  "finance.": msg("Действие с платежами"),
  "finance.lesson": msg("Отмечено занятие"),
  "finance.pay-lesson": msg("Отмечена оплата занятия"),
  "finance.declare": msg("Отмечена оплата"),
  "finance.refund": msg("Отмечен возврат"),
  "finance.review": msg("Решение по отметке преподавателя"),
  "finance.week": msg("Первая неделя ученика"),
  "finance.week-revision": msg("Пересмотр первой недели"),
  "finance.issue": msg("Запрошен выпуск ведомости"),
  "finance.statement.issued": msg("Ведомость выпущена"),
  "finance.report-transfer": msg("Преподаватель сообщил о переводе"),
  "finance.review-transfer": msg("Решение по переводу запрошено"),
  "finance.transfer-confirmed": msg("Решение по переводу подтверждено"),
  "finance.statement-action": msg("Действие с ведомостью"),
  "finance.terms": msg("Закреплены условия комиссии"),
};
const auditPrefixes = Object.keys(auditLabels).sort(
  (a, b) => b.length - a.length,
);
/** Подпись действия или null: незнакомый код показывается как есть. */
export function auditText(action: string) {
  const known = auditPrefixes.find((prefix) => action.startsWith(prefix));
  return known ? auditLabels[known]! : null;
}

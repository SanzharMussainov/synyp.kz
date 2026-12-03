import { msg } from "@/i18n/core";
// Подписи — ключи перевода (docs/I18N.md): выводящий их компонент вызывает t(...).
export const applicationStatus: Record<string, string> = {
  PENDING: msg("Ожидает решения"),
  APPROVED: msg("Одобрена"),
  REJECTED: msg("Отклонена"),
  CANCELLED: msg("Отменена родителем"),
};
export const enrollmentStatus: Record<string, string> = {
  ACTIVE: msg("Участие активно"),
  CANCELLATION_REQUESTED: msg("Запрошена отмена участия"),
  CANCELLED: msg("Участие отменено"),
  COMPLETED: msg("Участие завершено"),
};
export const reasonText: Record<string, string> = {
  SCHEDULE_CHANGED: msg("Изменилось расписание"),
  NO_LONGER_NEEDED: msg("Занятия больше не нужны"),
  LEVEL_MISMATCH: msg("Не подходит уровень"),
  NO_SEATS: msg("Нет свободных мест"),
  COURSE_COMPLETED: msg("Программа завершена"),
  OTHER: msg("Другая причина"),
};

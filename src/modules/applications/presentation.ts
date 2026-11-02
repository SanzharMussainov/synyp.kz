export const applicationStatus: Record<string, string> = {
  PENDING: "Ожидает решения",
  APPROVED: "Одобрена",
  REJECTED: "Отклонена",
  CANCELLED: "Отменена родителем",
};
export const enrollmentStatus: Record<string, string> = {
  ACTIVE: "Участие активно",
  CANCELLATION_REQUESTED: "Запрошена отмена участия",
  CANCELLED: "Участие отменено",
  COMPLETED: "Участие завершено",
};
export const reasonText: Record<string, string> = {
  SCHEDULE_CHANGED: "Изменилось расписание",
  NO_LONGER_NEEDED: "Занятия больше не нужны",
  LEVEL_MISMATCH: "Не подходит уровень",
  NO_SEATS: "Нет свободных мест",
  COURSE_COMPLETED: "Программа завершена",
  OTHER: "Другая причина",
};

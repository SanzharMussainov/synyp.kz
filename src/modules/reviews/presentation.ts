export const reasons = [
  "Спам",
  "Угрозы",
  "Персональные данные",
  "Оскорбления",
  "Нарушение правил площадки",
] as const;
export const states = {
  PENDING: "На проверке",
  APPROVED: "Опубликовано",
  REJECTED: "Отклонено",
  RETIRED: "Снято с публикации",
};
export const kinds = {
  AVATAR: "Фотография",
  REVIEW: "Отзыв",
  REPLY: "Ответ преподавателя",
};

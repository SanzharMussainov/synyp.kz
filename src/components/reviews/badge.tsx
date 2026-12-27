import { Avatar } from "./avatar";
import { displayRating } from "@/modules/reviews/policy";
import { getI18n } from "@/i18n/server";
export async function TeacherBadge({
  group,
}: {
  group: {
    avatarId: string | null;
    teacherName: string;
    ratingSum: number;
    reviewCount: number;
  };
}) {
  // Ни фото, ни оценок — показывать нечего: буква из имени и «Пока нет отзывов» на каждой
  // карточке ничего не сообщают (на странице группы об отзывах говорит свой раздел).
  if (!group.avatarId && !group.reviewCount) return null;
  const { t } = await getI18n();
  return (
    <span className="my-2 flex items-center gap-2 text-sm">
      <Avatar id={group.avatarId} name={group.teacherName} />
      <span>
        {/* Без оценок displayRating пишет ту же фразу по-русски — здесь она переводится. */}
        {group.reviewCount > 0
          ? displayRating(group.ratingSum, group.reviewCount)
          : t("Пока нет отзывов")}
        {group.reviewCount > 0 &&
          ` · ${t("Оценок: {n}", { n: group.reviewCount })}`}
      </span>
    </span>
  );
}

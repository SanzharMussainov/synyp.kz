import { Avatar } from "./avatar";
import { displayRating } from "@/modules/reviews/policy";
export function TeacherBadge({
  group,
}: {
  group: {
    avatarId: string | null;
    teacherName: string;
    ratingSum: number;
    reviewCount: number;
  };
}) {
  return (
    <span className="my-2 flex items-center gap-2 text-sm">
      <Avatar id={group.avatarId} name={group.teacherName} />
      <span>
        {displayRating(group.ratingSum, group.reviewCount)}
        {group.reviewCount > 0 && " · Оценок: " + group.reviewCount}
      </span>
    </span>
  );
}

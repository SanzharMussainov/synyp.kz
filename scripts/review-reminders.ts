import { prepareReviewReminders } from "../src/modules/reviews/reminders";
import { db } from "../src/lib/db";
try {
  console.log("Review reminders queued:", await prepareReviewReminders());
} finally {
  await db.$disconnect();
}

import { cleanAvatarFiles } from "../src/modules/reviews/avatar-files";
import { db } from "../src/lib/db";
try {
  console.log("Unused avatar files removed:", await cleanAvatarFiles());
} finally {
  await db.$disconnect();
}

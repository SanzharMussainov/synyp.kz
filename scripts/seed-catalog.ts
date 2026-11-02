import { db } from "../src/lib/db";
import { createCatalogFixture } from "./catalog-fixture";
const url = new URL(process.env.DATABASE_URL || "http://invalid");
if (
  process.env.DEPLOYMENT_ENV === "production" ||
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !["toptap_dev", "synyp_test"].includes(url.pathname.slice(1)) ||
  !process.argv.includes("--confirm-synthetic")
)
  throw new Error(
    "Разрешена только локальная dev/test БД и флаг --confirm-synthetic.",
  );
try {
  await createCatalogFixture();
  console.log(
    "Синтетический каталог подготовлен. Для просмотра включите CATALOG_DEMO_MODE=true локально. Реальные объявления не изменены.",
  );
} finally {
  await db.$disconnect();
}

import { headers } from "next/headers";
import { teachingPageUser } from "@/modules/teaching/page-user";
import { teachingOptions } from "@/modules/teaching/service";
import { translatedOptions } from "@/modules/teaching/presentation";
import { GroupEditor } from "@/components/teaching/forms";
import { getI18n } from "@/i18n/server";
export default async function Page() {
  await teachingPageUser();
  const { t } = await getI18n();
  const options = translatedOptions(await teachingOptions(await headers()), t);
  return (
    <main id="main">
      <h1 className="mb-6 text-3xl font-bold">{t("Новая группа")}</h1>
      <GroupEditor options={options} />
    </main>
  );
}

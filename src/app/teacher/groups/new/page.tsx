import { headers } from "next/headers";
import { teachingPageUser } from "@/modules/teaching/page-user";
import { teachingOptions } from "@/modules/teaching/service";
import { GroupEditor } from "@/components/teaching/forms";
export default async function Page() {
  await teachingPageUser();
  const options = await teachingOptions(await headers());
  return (
    <main id="main">
      <h1 className="mb-6 text-3xl font-bold">Новая группа</h1>
      <GroupEditor options={options} />
    </main>
  );
}

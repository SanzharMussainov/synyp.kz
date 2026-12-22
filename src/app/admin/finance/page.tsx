import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { FinancePage } from "@/components/finance/page";
import { getI18n } from "@/i18n/server";
import { findStatement } from "@/modules/finance/service";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ teacher?: string; status?: string; code?: string }>;
}) {
  const q = await searchParams;
  const code = typeof q.code === "string" ? q.code.slice(0, 200) : undefined;
  if (code) {
    const found = await findStatement(await headers(), code);
    if (found)
      redirect(
        (await getI18n()).lp(
          `/admin/finance?teacher=${found.teacherId}#statement-${found.id}`,
        ),
      );
  }
  return (
    <FinancePage
      role="ADMIN"
      teacherId={code ? undefined : q.teacher}
      filter={q.status || "all"}
      code={code}
    />
  );
}

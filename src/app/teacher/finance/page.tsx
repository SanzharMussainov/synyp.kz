import { FinancePage } from "@/components/finance/page";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  return (
    <FinancePage role="TEACHER" filter={(await searchParams).status || "all"} />
  );
}

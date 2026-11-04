import { FinancePage } from "@/components/finance/page";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ teacher?: string }>;
}) {
  const q = await searchParams;
  return <FinancePage role="ADMIN" teacherId={q.teacher} />;
}

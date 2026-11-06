import { Contributions } from "@/components/reviews/dashboard";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <Contributions role="TEACHER" query={await searchParams} />;
}

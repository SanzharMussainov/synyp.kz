import { ApplicationsList } from "@/components/applications/pages";
export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  return <ApplicationsList role="PARENT" searchParams={searchParams} />;
}

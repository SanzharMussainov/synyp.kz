import { ApplicationPage } from "@/components/applications/pages";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <ApplicationPage role="TEACHER" id={(await params).id} />;
}

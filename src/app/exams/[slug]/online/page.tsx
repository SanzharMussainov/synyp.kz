import {
  FacetLanding,
  facetMetadata,
  type FacetProps,
} from "@/components/catalog/landing";
// Подготовка к экзамену онлайн, например «Подготовка к IELTS онлайн».
export const dynamic = "force-dynamic";
export const generateMetadata = (props: FacetProps) =>
  facetMetadata("exam-online", props);
export default function ExamOnline(props: FacetProps) {
  return <FacetLanding kind="exam-online" props={props} />;
}

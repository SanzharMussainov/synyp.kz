import {
  FacetLanding,
  facetMetadata,
  type FacetProps,
} from "@/components/catalog/landing";
// Подготовка к экзамену в городе, например «Подготовка к ЕНТ в городе Астана»: очные
// группы с этим экзаменом в городе.
export const dynamic = "force-dynamic";
export const generateMetadata = (props: FacetProps) =>
  facetMetadata("exam-city", props);
export default function ExamInCity(props: FacetProps) {
  return <FacetLanding kind="exam-city" props={props} />;
}

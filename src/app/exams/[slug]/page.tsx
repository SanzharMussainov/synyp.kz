import {
  FacetLanding,
  facetMetadata,
  type FacetProps,
} from "@/components/catalog/landing";
// Подготовка к экзамену, например «Подготовка к ЕНТ»: группы с этим экзаменом, онлайн и
// очно, ссылки на города и онлайн-группы.
export const dynamic = "force-dynamic";
export const generateMetadata = (props: FacetProps) =>
  facetMetadata("exam", props);
export default function Exam(props: FacetProps) {
  return <FacetLanding kind="exam" props={props} />;
}

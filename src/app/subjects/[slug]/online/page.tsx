import {
  FacetLanding,
  facetMetadata,
  type FacetProps,
} from "@/components/catalog/landing";
// «Предмет онлайн», например «Английский язык онлайн»: онлайн-группы направления из
// любого города. Адрес «online» стоит на месте города и имеет приоритет над ним.
export const dynamic = "force-dynamic";
export const generateMetadata = (props: FacetProps) =>
  facetMetadata("subject-online", props);
export default function SubjectOnline(props: FacetProps) {
  return <FacetLanding kind="subject-online" props={props} />;
}

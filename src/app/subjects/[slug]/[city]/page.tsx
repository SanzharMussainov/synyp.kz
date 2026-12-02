import {
  ComboLanding,
  comboMetadata,
  type ComboProps,
} from "@/components/catalog/landing";
// «Предмет в городе», например «Английский язык в городе Алматы»: очные группы
// направления в этом городе, текст и вопросы-ответы из фактов каталога.
export const dynamic = "force-dynamic";
export const generateMetadata = (props: ComboProps) => comboMetadata(props);
export default function SubjectInCity(props: ComboProps) {
  return <ComboLanding props={props} />;
}

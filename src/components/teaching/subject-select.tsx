"use client";
import { CatalogSelect } from "@/components/ui/catalog-select";
import { useI18n } from "@/i18n/client";
export function SubjectSelect({
  items,
  initial = "",
  value,
  onChange,
}: {
  items: { id: string; name: string; category?: { name: string } }[];
  initial?: string;
  value?: string;
  onChange?: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <CatalogSelect
      name="subjectId"
      label={t("Предмет")}
      items={items}
      initial={initial}
      value={value}
      onChange={onChange}
      required
    />
  );
}

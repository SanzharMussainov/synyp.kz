"use client";
import { CatalogSelect } from "@/components/ui/catalog-select";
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
  return (
    <CatalogSelect
      name="subjectId"
      label="Предмет"
      items={items}
      initial={initial}
      value={value}
      onChange={onChange}
      required
    />
  );
}

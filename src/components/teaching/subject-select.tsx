"use client";
import { useState } from "react";
export function SubjectSelect({
  items,
  initial = "",
}: {
  items: { id: string; name: string; category?: { name: string } }[];
  initial?: string;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(initial);
  const visible = items.filter(
    (item) =>
      item.id === selected ||
      item.name
        .toLocaleLowerCase("ru")
        .includes(search.trim().toLocaleLowerCase("ru")),
  );
  const categories = [
    ...new Set(
      visible.map((item) => item.category?.name || "Другие направления"),
    ),
  ];
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Найти предмет
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Например, Python или домбра"
          className="mt-2 block w-full rounded-xl border p-3"
        />
      </label>
      <label className="block text-sm font-medium">
        Предмет
        <select
          name="subjectId"
          required
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="mt-2 block w-full rounded-xl border bg-white p-3"
        >
          <option value="">Выберите предмет</option>
          {categories.map((category) => (
            <optgroup key={category} label={category}>
              {visible
                .filter(
                  (item) =>
                    (item.category?.name || "Другие направления") === category,
                )
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {!visible.length && (
        <p className="text-sm text-muted-foreground">
          Предмет не найден. Измените запрос.
        </p>
      )}
    </div>
  );
}

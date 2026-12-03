"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import { useI18n } from "@/i18n/client";
// Названия пунктов и подпись приходят от сервера уже переведёнными.
type Item = { id: string; name: string; category?: { name: string } };
export function CatalogSelect({
  name,
  label,
  items,
  initial = "",
  value,
  onChange,
  required = false,
  disabled = false,
}: {
  name: string;
  label: string;
  items: Item[];
  initial?: string;
  value?: string;
  onChange?: (id: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [local, setLocal] = useState(initial),
    [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [active, setActive] = useState(0);
  const selected = value ?? local;
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  const id = useId();
  const filtered = (
    required ? items : [{ id: "", name: t("Не указано") }, ...items]
  ).filter((item) =>
    item.name
      .toLocaleLowerCase("ru")
      .includes(search.trim().toLocaleLowerCase("ru")),
  );
  const categories = [
    ...new Set(filtered.map((item) => item.category?.name || "")),
  ];
  const options = categories.flatMap((category) =>
    filtered.filter((item) => (item.category?.name || "") === category),
  );
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function choose(item: Item) {
    setLocal(item.id);
    onChange?.(item.id);
    setOpen(false);
    trigger.current?.focus();
  }
  function show() {
    setSearch("");
    setActive(0);
    setOpen(true);
  }
  return (
    <div
      ref={root}
      className="relative min-w-0"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
        if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          show();
          return;
        }
        if (
          open &&
          ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
        ) {
          event.preventDefault();
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? options.length - 1
                : Math.max(
                    0,
                    Math.min(
                      options.length - 1,
                      active + (event.key === "ArrowDown" ? 1 : -1),
                    ),
                  );
          setActive(next);
          root.current
            ?.querySelector(`[data-option-index="${next}"]`)
            ?.scrollIntoView({ block: "nearest" });
        }
        if (open && event.key === "Enter") {
          event.preventDefault();
          if (options[active]) choose(options[active]);
        }
      }}
    >
      <span id={`${id}-label`} className="block text-sm font-medium">
        {label}
      </span>
      <input type="hidden" name={name} value={selected} />
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-labelledby={`${id}-label`}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-haspopup="listbox"
        aria-required={required}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl border border-input bg-card px-3 py-3 text-left text-base focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
      >
        <span className="min-w-0 break-words">
          {items.find((item) => item.id === selected)?.name ||
            (required ? t("Выберите значение") : t("Не указано"))}
        </span>
        <ChevronDown aria-hidden size={18} className="shrink-0" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl bg-card shadow-soft shadow-xl">
          <div className="border-b p-2">
            <input
              ref={input}
              type="search"
              aria-label={t("Поиск: {label}", { label })}
              aria-controls={`${id}-list`}
              aria-activedescendant={
                options[active] ? `${id}-${active}` : undefined
              }
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setActive(0);
              }}
              className="w-full rounded-lg border p-3 text-base focus-visible:outline-primary"
              placeholder={t("Начните вводить название")}
            />
          </div>
          <div
            role="listbox"
            id={`${id}-list`}
            aria-labelledby={`${id}-label`}
            className="max-h-64 overflow-y-auto p-2"
          >
            {categories.map((category) => (
              <div
                role="group"
                aria-label={category || undefined}
                key={category}
              >
                {category && (
                  <p className="px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground">
                    {category}
                  </p>
                )}
                {options
                  .filter((item) => (item.category?.name || "") === category)
                  .map((item) => {
                    const index = options.indexOf(item);
                    return (
                      <div
                        role="option"
                        aria-selected={item.id === selected}
                        id={`${id}-${index}`}
                        data-option-index={index}
                        key={item.id}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(item)}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-3 text-sm ${index === active ? "bg-muted" : "hover:bg-muted"}`}
                      >
                        <span className="min-w-0 break-words">{item.name}</span>
                        {item.id === selected && (
                          <Check
                            aria-hidden
                            size={16}
                            className="shrink-0 text-primary"
                          />
                        )}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
          {/* Вне listbox: в нём допустимы только option и group. */}
          {!options.length && (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              {t("Ничего не найдено")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

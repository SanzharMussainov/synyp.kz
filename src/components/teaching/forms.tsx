"use client";
import { SubjectSelect } from "./subject-select";
import { CatalogSelect } from "@/components/ui/catalog-select";
import { useState, useRef, type FormEvent } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { GroupInput } from "@/modules/teaching/validation";
import { groupSchema, groupFieldErrors } from "@/modules/teaching/validation";
import { useTeachingNotice } from "./notifications";
import {
  timezoneCities,
  timezoneCitiesKk,
  weekdays,
  weekdaysKk,
} from "@/modules/catalog/presentation";
import { teachingLanguages } from "@/modules/teaching/presentation";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";
const field =
  "mt-2 block w-full rounded-xl border bg-card px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-primary";
function useCommand() {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const { t, lp, locale } = useI18n();
  const notify = useTeachingNotice();
  const sending = useRef(false);
  const headers = { "Content-Type": "application/json", [LANG_HINT]: locale };
  async function send(
    body: {
      action: string;
      id?: string;
      version?: number;
      [key: string]: unknown;
    },
    create = false,
    publish = false,
  ) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      let response = await fetch("/api/teaching", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      let result = await response.json();
      const savedId = response.ok ? result.id : undefined;
      if (response.ok && publish) {
        response = await fetch("/api/teaching", {
          method: "POST",
          headers,
          body: JSON.stringify({
            action: "submit",
            id: result.id,
            version: create ? 0 : (body.version ?? 0) + 1,
          }),
        });
        const submitted = await response.json();
        if (!response.ok) {
          // The draft already exists even when moderation submission is refused.
          if (create) router.push(lp(`/teacher/groups/${result.id}`));
          router.refresh();
        }
        result = {
          ...result,
          message: response.ok
            ? t(
                "Группа отправлена на проверку. После одобрения она появится в каталоге",
              )
            : submitted.message,
        };
      }
      notify({
        path: create && savedId ? lp(`/teacher/groups/${savedId}`) : path,
        message: result.message,
        error: !response.ok,
      });
      if (response.ok) {
        if (create) router.push(lp(`/teacher/groups/${result.id}`));
        router.refresh();
      }
    } catch {
      notify({
        path,
        message: t("Не удалось связаться с сервером. Проверьте соединение."),
        error: true,
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return { busy, send };
}
type Options = {
  subjects: { id: string; name: string; category?: { name: string } }[];
  levels: { id: string; name: string }[];
  exams: { id: string; name: string }[];
  cities: { id: string; name: string }[];
  languages: { id: string; name: string }[];
  components?: {
    id: string;
    name: string;
    subjectId: string | null;
    examId: string;
    specification: string;
  }[];
};
const clock = (n: number) =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const minutes = (text: string) => {
  const [h, m] = text.split(":").map(Number);
  return h! * 60 + m!;
};
export function GroupEditor({
  id,
  version = 0,
  initial,
  options,
  pendingReview = false,
}: {
  id?: string;
  version?: number;
  initial?: GroupInput;
  options: Options;
  pendingReview?: boolean;
}) {
  const { busy, send } = useCommand();
  const { t, locale } = useI18n();
  const notify = useTeachingNotice();
  const path = usePathname();
  const [format, setFormat] = useState(initial?.format || "ONLINE");
  const [subjectId, setSubjectId] = useState(initial?.subjectId || "");
  const [examId, setExamId] = useState(initial?.examId || "");
  const [componentId, setComponentId] = useState(
    initial?.examComponentId || "",
  );
  const [suggestion, setSuggestion] = useState("");
  const [suggestionMessage, setSuggestionMessage] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const components = (options.components || []).filter(
    (c) => c.examId === examId,
  );
  async function suggestLevel() {
    setSuggesting(true);
    try {
      const r = await fetch("/api/teaching", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify({ action: "suggest-level", name: suggestion }),
      });
      const body = await r.json();
      setSuggestionMessage(
        r.ok
          ? t(
              "Предложение передано администратору. После одобрения уровень появится в списке.",
            )
          : body.message,
      );
    } catch {
      setSuggestionMessage(t("Нет связи с сервером."));
    } finally {
      setSuggesting(false);
    }
  }
  const [slots, setSlots] = useState(
    initial?.schedule || [{ weekday: 1, startMinute: 1080, endMinute: 1140 }],
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (key: string) => String(f.get(key) || "");
    const data = {
      title: text("title"),
      description: text("description"),
      subjectId: text("subjectId"),
      levelId: text("levelId"),
      examId: text("examId"),
      examComponentId: text("examComponentId"),
      format,
      cityId: format === "ONLINE" ? "" : text("cityId"),
      venue: format === "ONLINE" ? "" : text("venue"),
      teachingLanguage: text("teachingLanguage"),
      timezone: text("timezone"),
      startDate: text("startDate"),
      lessonPrice: text("lessonPrice") || undefined,
      monthlyPrice: text("monthlyPrice"),
      capacity: Number(f.get("capacity")),
      trialLesson: f.get("trialLesson") === "on",
      schedule: slots,
    };
    const parsed = groupSchema.safeParse(data);
    if (!parsed.success) {
      notify({
        path,
        message: groupFieldErrors(parsed.error.issues, t),
        error: true,
      });
      return;
    }
    await send(
      id ? { action: "save", id, version, data } : { action: "create", data },
      !id,
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
        "publish",
    );
  }
  const select = (
    name: string,
    label: string,
    items: { id: string; name: string }[],
    value = "",
    required = false,
  ) => (
    <label className="text-sm font-medium">
      {label}
      <select
        name={name}
        defaultValue={value}
        required={required}
        className={field}
      >
        <option value="">
          {required ? t("Выберите значение") : t("Не указано")}
        </option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      id="group-editor"
      noValidate
      onSubmit={submit}
      className="space-y-6 rounded-2xl bg-card shadow-soft p-5 sm:p-8"
    >
      <p className="text-sm text-muted-foreground">
        {id
          ? t(
              "Отправленные на проверку изменения смотрит модератор. Пока он не решит, в каталоге остаётся прежняя версия. Не указывайте контакты и данные детей.",
            )
          : t(
              "Черновик видите только вы. После проверки группа появится в каталоге. Не указывайте контакты и данные детей.",
            )}
      </p>
      <fieldset disabled={busy} className="space-y-6">
        <label className="block text-sm font-medium">
          {t("Название")}
          <input
            className={field}
            name="title"
            defaultValue={initial?.title}
            minLength={5}
            maxLength={120}
            required
          />
        </label>
        <label className="block text-sm font-medium">
          {t("Описание программы")}
          <textarea
            className={field}
            name="description"
            defaultValue={initial?.description}
            rows={7}
            minLength={40}
            maxLength={8000}
            required
          />
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <SubjectSelect
            items={options.subjects}
            value={subjectId}
            onChange={setSubjectId}
          />
          <CatalogSelect
            name="levelId"
            label={t("Класс или уровень")}
            items={options.levels}
            initial={initial?.levelId}
          />
          <CatalogSelect
            name="examId"
            label={t("Экзамен")}
            items={options.exams}
            value={examId}
            onChange={(value) => {
              setExamId(value);
              setComponentId("");
            }}
          />
          {!!components.length && (
            <div>
              <CatalogSelect
                name="examComponentId"
                label={t("Раздел экзамена")}
                value={componentId}
                items={components}
                onChange={(value) => {
                  setComponentId(value);
                  const component = components.find((c) => c.id === value);
                  if (component?.subjectId) setSubjectId(component.subjectId);
                }}
              />
              <p className="mt-2 text-sm text-muted-foreground">
                {components.find((c) => c.id === componentId)?.specification ||
                  t(
                    "Выберите раздел или оставьте весь экзамен. Перечень относится к указанной квалификации.",
                  )}
              </p>
            </div>
          )}
          <label className="text-sm font-medium">
            {t("Формат")}
            <select
              className={field}
              value={format}
              onChange={(e) =>
                setFormat(e.target.value as "ONLINE" | "OFFLINE")
              }
            >
              <option value="ONLINE">{t("Онлайн")}</option>
              <option value="OFFLINE">{t("Офлайн")}</option>
            </select>
          </label>
          {format === "OFFLINE" && (
            <>
              {select(
                "cityId",
                t("Город"),
                options.cities,
                initial?.cityId,
                true,
              )}
              <label className="text-sm font-medium">
                {t("Место занятий (без контактов)")}
                <input
                  className={field}
                  name="venue"
                  defaultValue={initial?.venue}
                  maxLength={200}
                />
              </label>
            </>
          )}
        </div>
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer font-medium">
            {t("Предложить отсутствующий уровень")}
          </summary>
          <label className="mt-3 block text-sm">
            {t("Название нового уровня")}
            <input
              className={field}
              value={suggestion}
              onChange={(e) => setSuggestion(e.target.value)}
              maxLength={100}
            />
          </label>
          <Button
            type="button"
            className="mt-3"
            disabled={suggesting || suggestion.trim().length < 2}
            onClick={suggestLevel}
          >
            {t("Предложить уровень")}
          </Button>
          <p role="status" className="mt-2 text-sm">
            {suggestionMessage}
          </p>
        </details>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-medium">
            {t("Язык преподавания")}
            <input
              className={field}
              name="teachingLanguage"
              defaultValue={initial?.teachingLanguage || teachingLanguages[0]}
              minLength={2}
              maxLength={50}
              required
              list="teaching-languages"
            />
            <datalist id="teaching-languages">
              {options.languages.map((v) => (
                <option key={v.id} value={v.id} label={v.name} />
              ))}
            </datalist>
          </label>
          <label className="text-sm font-medium">
            {t("Время занятий (по какому городу)")}
            <select
              className={field}
              name="timezone"
              defaultValue={initial?.timezone || "Asia/Almaty"}
            >
              {Object.entries(
                locale === "kk" ? timezoneCitiesKk : timezoneCities,
              ).map(([v, city]) => (
                <option key={v} value={v}>
                  {v === "Asia/Almaty"
                    ? t("Алматы, Астана и другие города")
                    : city}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            {t("Дата начала")}
            <input
              type="date"
              name="startDate"
              className={field}
              defaultValue={initial?.startDate}
              min="2020-01-01"
              max="2100-12-31"
              required
            />
          </label>
          <label className="text-sm font-medium">
            {t("Стоимость одного занятия, ₸")}
            <input
              name="lessonPrice"
              className={field}
              defaultValue={initial?.lessonPrice}
              inputMode="decimal"
              pattern="[0-9]{1,9}([.,][0-9]{1,2})?"
            />
          </label>
          <label className="text-sm font-medium">
            {t("Стоимость в месяц, ₸")}
            <input
              name="monthlyPrice"
              className={field}
              defaultValue={initial?.monthlyPrice}
              inputMode="decimal"
              maxLength={12}
              pattern="[0-9]{1,9}([.,][0-9]{1,2})?"
              required
            />
          </label>
          <label className="text-sm font-medium">
            {t("Сколько мест в группе")}
            <input
              type="number"
              name="capacity"
              className={field}
              defaultValue={initial?.capacity || 8}
              min={1}
              max={1000}
              required
            />
          </label>
          <label className="flex items-start gap-3 text-sm font-medium sm:col-span-2">
            <input
              type="checkbox"
              name="trialLesson"
              defaultChecked={initial?.trialLesson ?? false}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span>
              {t("Первое занятие бесплатно (пробное)")}
              <span className="mt-1 block font-normal text-muted-foreground">
                {t(
                  "В каталоге появится отметка, и родители смогут найти группу кнопкой «Пробное бесплатно». Комиссия за бесплатное занятие не начисляется.",
                )}
              </span>
            </span>
          </label>
        </div>
        <div>
          <h2 className="text-xl font-semibold">{t("Расписание")}</h2>
          <p className="my-2 text-sm text-muted-foreground">
            {t(
              "Время в выбранном часовом поясе. Для разных дней добавьте отдельные занятия.",
            )}
          </p>
          {slots.map((slot, i) => (
            <div
              key={i}
              className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
            >
              <label className="text-sm">
                {t("День {n}", { n: i + 1 })}
                <select
                  className={field}
                  value={slot.weekday}
                  onChange={(e) =>
                    setSlots(
                      slots.map((s, j) =>
                        i === j ? { ...s, weekday: Number(e.target.value) } : s,
                      ),
                    )
                  }
                >
                  {(locale === "kk" ? weekdaysKk : weekdays)
                    .slice(1)
                    .map((name, j) => (
                      <option key={j} value={j + 1}>
                        {name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-sm">
                {t("Начало {n}", { n: i + 1 })}
                <input
                  type="time"
                  className={field}
                  value={clock(slot.startMinute)}
                  required
                  onChange={(e) =>
                    setSlots(
                      slots.map((s, j) =>
                        i === j
                          ? { ...s, startMinute: minutes(e.target.value) }
                          : s,
                      ),
                    )
                  }
                />
              </label>
              <label className="text-sm">
                {t("Окончание {n}", { n: i + 1 })}
                <input
                  type="time"
                  className={field}
                  value={clock(slot.endMinute)}
                  required
                  onChange={(e) =>
                    setSlots(
                      slots.map((s, j) =>
                        i === j
                          ? { ...s, endMinute: minutes(e.target.value) }
                          : s,
                      ),
                    )
                  }
                />
              </label>
              <Button
                type="button"
                variant="outline"
                disabled={slots.length === 1}
                onClick={() => setSlots(slots.filter((_, j) => j !== i))}
              >
                {t("Убрать")}
              </Button>
            </div>
          ))}
          <Button
            className="mt-4"
            type="button"
            variant="outline"
            disabled={slots.length >= 21}
            onClick={() =>
              setSlots([
                ...slots,
                { weekday: 1, startMinute: 1080, endMinute: 1140 },
              ])
            }
          >
            {t("Добавить занятие")}
          </Button>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            type="submit"
            disabled={!options.subjects.length}
          >
            {busy ? t("Сохраняем…") : t("Сохранить черновик")}
          </Button>
          <Button
            type="submit"
            name="intent"
            value="publish"
            disabled={!options.subjects.length || pendingReview}
          >
            {t("Отправить на проверку")}
          </Button>
        </div>
        {pendingReview && (
          <p className="text-sm text-sun-ink">
            {t(
              "Группа на проверке. Чтобы изменить заявку на публикацию, сохраните изменения как новый черновик.",
            )}
          </p>
        )}
        {!options.subjects.length && (
          <p className="text-sm">
            {t(
              "Справочник предметов пока не заполнен. Создание группы станет доступно после его заполнения.",
            )}
          </p>
        )}
      </fieldset>
    </form>
  );
}
export function GroupActions({
  id,
  version,
  status,
  seats,
}: {
  id: string;
  version: number;
  status: string;
  hasDraft: boolean;
  seats: number;
}) {
  const { busy, send } = useCommand();
  const { t } = useI18n();
  const [archive, setArchive] = useState(false);
  return (
    <section className="my-6 rounded-2xl bg-card shadow-soft p-5">
      <h2 className="mb-4 text-xl font-semibold">{t("Управление группой")}</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        {t(
          "Кнопка «Отправить на проверку» сохраняет изменения и отправляет их модератору; после одобрения группа появится в каталоге. При паузе группа скрывается из каталога; архивирование необратимо через кабинет.",
        )}
      </p>
      <div className="flex flex-wrap gap-3">
        {status === "PUBLISHED" && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => send({ action: "pause", id, version })}
          >
            {t("Приостановить набор")}
          </Button>
        )}
        {status === "PAUSED" && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => send({ action: "resume", id, version })}
          >
            {t("Возобновить одобренную версию")}
          </Button>
        )}
        {status !== "ARCHIVED" && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setArchive(!archive)}
          >
            {t("В архив")}
          </Button>
        )}
      </div>
      {archive && (
        <div className="my-4 rounded-xl bg-sun p-4">
          <p className="mb-3 text-sm">
            {t(
              "Группа исчезнет из каталога. История сохранится, редактирование и возврат из архива недоступны.",
            )}
          </p>
          <Button
            disabled={busy}
            onClick={() => send({ action: "archive", id, version })}
          >
            {t("Подтвердить архивирование")}
          </Button>
        </div>
      )}
      {status !== "ARCHIVED" && (
        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send({
              action: "seats",
              id,
              version,
              seats: Number(new FormData(e.currentTarget).get("seats")),
            });
          }}
        >
          <label className="text-sm">
            {t("Места, занятые учениками не через Synyp")}
            <input
              name="seats"
              type="number"
              className={field}
              defaultValue={seats}
              min={0}
              max={1000}
              required
            />
          </label>
          <Button disabled={busy} variant="outline" type="submit">
            {t("Обновить места")}
          </Button>
        </form>
      )}
    </section>
  );
}
export function PublicProfileEditor({
  version,
  name,
  biography,
  hasDraft,
}: {
  version: number;
  name: string;
  biography: string;
  hasDraft: boolean;
}) {
  const { busy, send } = useCommand();
  const { t } = useI18n();
  return (
    <section
      id="public-profile"
      className="my-10 scroll-mt-6 rounded-2xl bg-card shadow-soft p-6"
    >
      <h2 className="text-2xl font-semibold">{t("Публичный профиль")}</h2>
      <p className="my-3 text-sm text-muted-foreground">
        {t(
          "Имя и биография проходят отдельную проверку. Не добавляйте телефон, email, ссылки или данные детей.",
        )}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void send({
            action: "profile-save",
            version,
            data: {
              displayName: data.get("displayName"),
              biography: data.get("biography"),
            },
          });
        }}
      >
        <label className="block text-sm">
          {t("Публичное имя")}
          <input
            className={field}
            name="displayName"
            defaultValue={name}
            minLength={2}
            maxLength={100}
            required
          />
        </label>
        <label className="mt-5 block text-sm">
          {t("О себе и подходе к занятиям")}
          <textarea
            className={field}
            name="biography"
            defaultValue={biography}
            rows={5}
            minLength={40}
            maxLength={5000}
            required
          />
        </label>
        <Button className="mt-4" type="submit" disabled={busy}>
          {t("Сохранить черновик профиля")}
        </Button>
      </form>
      {hasDraft && (
        <Button
          className="mt-4"
          variant="outline"
          disabled={busy}
          onClick={() => send({ action: "profile-submit", version })}
        >
          {t("Отправить сохранённый профиль на проверку")}
        </Button>
      )}
    </section>
  );
}

import Link from "next/link";
import { getI18n } from "@/i18n/server";

export type FirstStepsState = {
  phone: boolean;
  /** Public profile: approved, sent for review, or not yet sent. */
  profile: "approved" | "review" | "todo";
  groupCreated: boolean;
  /** First group: published, sent for review, or not yet sent. */
  group: "published" | "review" | "todo";
  firstGroupId: string | null;
};

type Step = {
  title: string;
  text: string;
  done: boolean;
  href?: string;
  action?: string;
};

/**
 * «Первые шаги» нового преподавателя: что сделать, чтобы группа появилась в каталоге.
 * Показывается, пока профиль не одобрен или нет опубликованной группы.
 */
export async function TeacherFirstSteps({ state }: { state: FirstStepsState }) {
  const { t, lp } = await getI18n();
  const steps: Step[] = [
    {
      title: t("Добавьте телефон"),
      text: t(
        "Он нужен для публикации и закрыт для всех. Родитель увидит его только после того, как вы одобрите его заявку.",
      ),
      done: state.phone,
      href: lp("/account"),
      action: t("Добавить телефон"),
    },
    {
      title: t("Заполните публичный профиль"),
      text:
        state.profile === "review"
          ? t("Профиль на проверке. Можно продолжать: создайте группу.")
          : t(
              "Имя и пару абзацев о себе и о том, как вы занимаетесь. Без телефона, ссылок и данных детей. Сохраните и отправьте на проверку.",
            ),
      done: state.profile !== "todo",
      href: "#public-profile",
      action: t("Заполнить профиль"),
    },
    {
      title: t("Создайте группу"),
      text: t(
        "Предмет, уровень, расписание, цена и число мест. Сначала можно сохранить черновик.",
      ),
      done: state.groupCreated,
      href: lp("/teacher/groups/new"),
      action: t("Создать группу"),
    },
    {
      title: t("Отправьте группу на проверку"),
      text:
        state.group === "review"
          ? t("Группа на проверке. После одобрения она появится в каталоге.")
          : t(
              "Кнопка «Отправить на проверку» внизу формы группы. Модератор проверит описание и опубликует группу.",
            ),
      done: state.group !== "todo",
      href: state.firstGroupId
        ? lp(`/teacher/groups/${state.firstGroupId}`)
        : undefined,
      action: t("Открыть группу"),
    },
  ];
  const next = steps.findIndex((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section
      aria-labelledby="first-steps"
      className="my-6 rounded-3xl bg-card p-6 shadow-soft"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="first-steps" className="text-xl font-black">
          {t("Первые шаги")}
        </h2>
        <p className="text-sm font-semibold text-muted-foreground">
          {t("Готово {done} из {total}", {
            done: doneCount,
            total: steps.length,
          })}
        </p>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {t("Четыре шага — и группа появится в каталоге. Размещение бесплатно.")}
      </p>
      <ol className="mt-5 space-y-3">
        {steps.map((step, i) => (
          <li
            key={step.title}
            className={`flex gap-3 rounded-2xl p-4 ${i === next ? "bg-sun text-sun-ink" : "bg-muted"}`}
          >
            <span
              aria-hidden
              className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-black ${step.done ? "bg-mint text-mint-ink" : "bg-card"}`}
            >
              {step.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0">
              <p className="font-bold">
                {step.title}
                <span className="sr-only">
                  {step.done
                    ? t(" — готово")
                    : i === next
                      ? t(" — следующий шаг")
                      : ""}
                </span>
              </p>
              <p className="mt-1 text-sm">{step.text}</p>
              {i === next && step.href && (
                <Link
                  href={step.href}
                  className="mt-2 inline-block text-sm font-bold underline"
                >
                  {step.action} →
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

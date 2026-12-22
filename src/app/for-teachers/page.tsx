import Link from "next/link";
import {
  CalendarCheck,
  HandCoins,
  Lock,
  MapPin,
  MessageSquareText,
  UserCheck,
  Users,
} from "lucide-react";
import { Marketplace } from "@/components/catalog/marketplace";
import { SoftLight } from "@/components/brand/soft-light";
import { Button } from "@/components/ui/button";
import { tones, type Tone } from "@/components/ui/tone";
import { Words } from "@/components/ui/words";
import { msg } from "@/i18n/core";
import { getI18n } from "@/i18n/server";
import { publicMetadata } from "@/modules/catalog/seo";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const { t } = await getI18n();
  return publicMetadata(
    t("Преподавателям: группы и ученики"),
    t(
      "Ведите групповые занятия на synyp.kz: оплата от родителей напрямую, комиссия только за первую неделю нового ученика, свои ученики без комиссии.",
    ),
    "/for-teachers",
  );
}

// Все утверждения страницы следуют BUSINESS_RULES.md (правила 1, 4, 5, 9, 11, 15, 20–23).
// Меняя условия, меняйте оба документа и казахский перевод (src/i18n/kk/content.ts).
const benefits = [
  [
    HandCoins,
    "peach",
    msg("Оплата напрямую вам"),
    msg(
      "Родители платят за занятия вам, как вы договоритесь. Synyp не принимает и не удерживает эти деньги.",
    ),
  ],
  [
    Users,
    "mint",
    msg("Свои ученики — без комиссии"),
    msg(
      "Учеников, которых вы привели сами, достаточно отметить числом занятых мест. Комиссия за них не начисляется.",
    ),
  ],
  [
    UserCheck,
    "lilac",
    msg("Вы решаете, кого принять"),
    msg(
      "Каждую заявку одобряете вы. Если заявка ждёт ответа, через 3 часа придёт напоминание на почту. Набор можно приостановить в любой момент и возобновить позже.",
    ),
  ],
  [
    Lock,
    "sky",
    msg("Контакты под защитой"),
    msg(
      "Ваш телефон и email не публикуются. Родитель видит их только после того, как вы одобрили его заявку.",
    ),
  ],
  [
    MessageSquareText,
    "sun",
    msg("Отзывы от настоящих учеников"),
    msg(
      "Отзыв может оставить только родитель, записанный к вам через сайт. Каждый отзыв проходит проверку, и вы можете на него ответить.",
    ),
  ],
  [
    MapPin,
    "sand",
    msg("Онлайн и в вашем городе"),
    msg(
      "Группа попадает в каталог с поиском по предмету, уровню, городу, расписанию и цене — её находят те, кому она подходит.",
    ),
  ],
] as const satisfies readonly (readonly [unknown, Tone, string, string])[];

const steps = [
  [
    msg("Создайте аккаунт"),
    msg(
      "Выберите тип «Преподаватель», укажите публичное имя и подтвердите email.",
    ),
  ],
  [
    msg("Опишите группу"),
    msg(
      "Предмет, уровень, расписание, цена, число мест. Для публикации нужен ваш контактный телефон — он останется закрытым.",
    ),
  ],
  [
    msg("Отправьте на проверку"),
    msg(
      "Модератор проверяет описание. После одобрения группа появляется в каталоге.",
    ),
  ],
  [
    msg("Принимайте заявки"),
    msg(
      "Одобряйте подходящие заявки и ведите занятия. Раз в месяц — одна ведомость на все ваши группы.",
    ),
  ],
] as const;

const questions = [
  [
    msg("Как и когда платить комиссию?"),
    msg(
      "В кабинете вы отмечаете проведённые и оплаченные занятия. После проверки Synyp выпускает ведомость — одну в месяц на все ваши группы. Вы переводите сумму банковским переводом и сообщаете об этом в кабинете. Оплаты картой на сайте нет.",
    ),
  ],
  [
    msg("Кто платит налоги с оплаты за занятия?"),
    msg(
      "Вы сами, по своему налоговому режиму: деньги за занятия получаете вы, а не Synyp. Чек или другой документ родителю тоже выдаёте вы. Synyp платит налоги только со своей комиссии.",
    ),
  ],
  [
    msg("Что если занятие отменилось или я вернул деньги?"),
    msg(
      "Отменённые занятия в комиссию не входят. Возврат родителю уменьшает комиссию: разница учитывается в следующей ведомости, а переплата остаётся вашим кредитом на будущие ведомости.",
    ),
  ],
  [
    msg("Ученик ушёл и вернулся. Комиссия будет снова?"),
    msg(
      "Нет. Комиссия считается один раз для ученика в группе. Возвращение в ту же группу новой комиссии не создаёт.",
    ),
  ],
  [
    msg("Можно ли менять цену и расписание?"),
    msg(
      "Да. Изменения проходят проверку, а до её окончания в каталоге остаётся прежняя версия. Для уже записанных учеников цена занятия фиксируется при их первой заявке.",
    ),
  ],
  [
    msg("Как найти учеников быстрее?"),
    msg(
      "Отправьте ссылку на группу в родительские чаты: в кабинете у опубликованной группы есть кнопка «Поделиться в WhatsApp», и в чате появится карточка с названием, временем и ценой. Отметка «Первое занятие бесплатно» тоже помогает: родители находят такие группы отдельной кнопкой. Её удобнее поставить сразу при создании группы — любое изменение условий проходит проверку, а заявки на прежние условия придётся отклонить.",
    ),
  ],
  [
    msg("Родитель может подать заявку без регистрации?"),
    msg(
      "Да: он оставляет имя и телефон с WhatsApp. Телефон вы увидите, когда одобрите заявку, — тогда напишите родителю сами. Статус такой заявки родитель на сайте не видит, а правила комиссии те же, что для зарегистрированных родителей. Если одна семья подала заявку и без регистрации, и из аккаунта, вы увидите одинаковый телефон — оставьте одно участие, лишнее завершите.",
    ),
  ],
  [
    msg("Нужно ли вводить данные детей?"),
    msg(
      "Нет. Synyp не собирает имена, даты рождения и документы детей — ни от вас, ни от родителей.",
    ),
  ],
] as const;

export default async function ForTeachers() {
  const { t, lp } = await getI18n();
  // Выделение внутри заголовка: фраза целиком, выделенные слова — переменной {mark}.
  const [headBefore = "", headAfter = ""] = t(
    "Ведите группы. Комиссия — только за {mark} ученика.",
  ).split("{mark}");
  return (
    <Marketplace>
      <section className="relative isolate flex flex-col items-center gap-5 pt-10 pb-16 text-center sm:pt-16 sm:pb-20">
        <SoftLight tones={["peach", "mint", "sun"]} />
        <p className="motion-rise rounded-full bg-card px-4 py-1.5 text-[15px] font-bold text-muted-foreground shadow-sm">
          {t("Преподавателям")}
        </p>
        <h1 className="display max-w-[900px] text-[clamp(2.3rem,5.6vw,4.25rem)]">
          <Words
            parts={[headBefore, { mark: t("первую неделю") }, headAfter]}
          />
        </h1>
        <p className="lead motion-rise motion-step-2 max-w-[640px]">
          {t(
            "Synyp приводит родителей в ваши группы. Деньги за занятия вы получаете напрямую, а площадке платите один раз за каждого нового ученика.",
          )}
        </p>
        <div className="motion-rise motion-step-3 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href={lp("/register?role=teacher")}>
              {t("Создать аккаунт преподавателя")}
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="#commission">{t("Как считается комиссия")}</Link>
          </Button>
        </div>
      </section>

      <section
        id="commission"
        className="grid scroll-mt-6 items-center gap-8 rounded-[2.5rem] bg-warm px-5 py-10 sm:px-10 sm:py-14 lg:grid-cols-2"
      >
        <div>
          <h2 className="section-title motion-focus">
            {t("Сколько это стоит")}
          </h2>
          <ul className="motion-cascade mt-6 space-y-3.5 text-[17px]">
            <li className="rounded-2xl bg-mint px-4 py-3 text-mint-ink">
              <strong>{t("До 1 января 2027 года — без комиссии.")}</strong>{" "}
              {t(
                "За учеников, которые впервые подали заявку в вашу группу до этой даты, комиссии нет совсем, даже за их январские занятия.",
              )}
            </li>
            <li>
              <strong>{t("Размещение бесплатно.")}</strong>{" "}
              {t("Профиль и группы в каталоге не стоят ничего.")}
            </li>
            <li>
              <strong>{t("Комиссия — один раз.")}</strong>{" "}
              {t(
                "Это стоимость занятий, которые новый ученик посетил и оплатил за свои первые семь дней.",
              )}
            </li>
            <li>
              <strong>{t("Дальше — ноль.")}</strong>{" "}
              {t("Со второй недели и на всё время обучения комиссии нет.")}
            </li>
            <li>
              <strong>{t("Цену назначаете вы.")}</strong>{" "}
              {t(
                "Комиссия считается от вашей цены занятия, а не от фиксированного тарифа.",
              )}
            </li>
          </ul>
        </div>
        <div className="motion-lift rounded-[2rem] bg-card p-6 shadow-glow sm:p-8">
          <p className="text-sm font-bold text-primary-ink">{t("Пример")}</p>
          <p className="mt-1 text-muted-foreground">
            {t("Занятие стоит 3 000 ₸, три занятия в неделю.")}
          </p>
          <dl className="motion-cascade mt-5 space-y-3 text-[17px]">
            {(
              [
                [t("Первая неделя: 3 занятия × 3 000 ₸"), "9 000 ₸"],
                [t("Вторая неделя и дальше"), "0 ₸"],
                [t("Ученик ушёл и вернулся в группу"), "0 ₸"],
                [t("Ученики, которых вы привели сами"), "0 ₸"],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="flex items-baseline justify-between gap-4 border-b border-dashed pb-3 last:border-0 last:pb-0"
              >
                <dt>{label}</dt>
                <dd className="shrink-0 text-xl font-black tracking-[-0.02em]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-sm text-muted-foreground">
            {t(
              "Комиссия за этого ученика — 9 000 ₸ за всё время его обучения в группе.",
            )}
          </p>
        </div>
      </section>

      <section className="pt-20">
        <h2 className="section-title motion-focus text-center">
          {t("Чем удобен Synyp")}
        </h2>
        <ul className="motion-cascade mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {benefits.map(([Icon, tone, title, text]) => (
            <li
              key={title}
              className={`motion-lift flex flex-col gap-3 rounded-[2rem] p-7 ${tones[tone].bg}`}
            >
              <span
                aria-hidden
                className={`motion-hop grid size-14 place-items-center rounded-[1.25rem] bg-card ${tones[tone].ink}`}
              >
                <Icon size={28} />
              </span>
              <h3 className="mt-2 text-xl font-black">{t(title)}</h3>
              <p className="text-muted-foreground">{t(text)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="pt-20">
        <h2 className="section-title motion-focus text-center">
          {t("Как начать")}
        </h2>
        <ol className="motion-cascade mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([title, text], index) => (
            // Порядок шагов передаёт <ol>; крупная цифра — оформление.
            <li
              key={title}
              className="motion-lift relative isolate flex flex-col gap-2.5 overflow-hidden rounded-[2rem] bg-card p-6 pt-20 shadow-soft hover:shadow-md"
            >
              <span
                aria-hidden
                className="absolute top-2 left-5 -z-10 text-[5.5rem] leading-none font-black tracking-[-0.06em] text-peach-line"
              >
                {index + 1}
              </span>
              <h3 className="text-lg font-black">{t(title)}</h3>
              <p className="text-[15px] text-muted-foreground">{t(text)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-3xl pt-20">
        <h2 className="section-title motion-focus text-center">
          {t("Частые вопросы")}
        </h2>
        <div className="motion-cascade mt-10 space-y-3">
          {questions.map(([question, answer]) => (
            <details
              key={question}
              className="motion-details rounded-3xl bg-card px-6 py-4 shadow-soft"
            >
              <summary className="motion-summary text-lg font-bold">
                {t(question)}
              </summary>
              <p className="mt-3 text-muted-foreground">{t(answer)}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="motion-reveal relative isolate mt-20 flex flex-col items-center gap-4 overflow-hidden rounded-[2.5rem] bg-primary px-6 py-14 text-center text-primary-foreground sm:py-16">
        <span
          aria-hidden
          className="dot-field -top-12 -right-12 h-52 w-52 [--dot:var(--glass)]"
        />
        <CalendarCheck aria-hidden size={40} />
        <h2 className="max-w-xl text-[clamp(2rem,1.5rem+2vw,2.75rem)] leading-[1.08] font-black tracking-[-0.03em]">
          {t("Соберите свою первую группу на Synyp")}
        </h2>
        <p className="max-w-xl">
          {t(
            "Регистрация занимает несколько минут. Группу можно сохранить как черновик и отправить на проверку, когда будете готовы.",
          )}
        </p>
        <Button asChild variant="light" size="lg" className="mt-2">
          <Link href={lp("/register?role=teacher")}>
            {t("Стать преподавателем")}
          </Link>
        </Button>
      </section>
    </Marketplace>
  );
}

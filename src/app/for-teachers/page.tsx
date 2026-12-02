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
import { Button } from "@/components/ui/button";
import { tones, type Tone } from "@/components/ui/tone";
import { publicMetadata } from "@/modules/catalog/seo";

export const dynamic = "force-dynamic";
export const generateMetadata = () =>
  publicMetadata(
    "Преподавателям: группы и ученики",
    "Ведите групповые занятия на synyp.kz: оплата от родителей напрямую, комиссия только за первую неделю нового ученика, свои ученики без комиссии.",
    "/for-teachers",
  );

// Все утверждения страницы следуют BUSINESS_RULES.md (правила 1, 4, 5, 9, 11, 15, 20–23).
// Меняя условия, меняйте оба документа.
const benefits = [
  [
    HandCoins,
    "peach",
    "Оплата напрямую вам",
    "Родители платят за занятия вам, как вы договоритесь. Synyp не принимает и не удерживает эти деньги.",
  ],
  [
    Users,
    "mint",
    "Свои ученики — без комиссии",
    "Учеников, которых вы привели сами, достаточно отметить числом занятых мест. Комиссия за них не начисляется.",
  ],
  [
    UserCheck,
    "lilac",
    "Вы решаете, кого принять",
    "Каждую заявку одобряете вы. Если заявка ждёт ответа, через 3 часа придёт напоминание на почту. Набор можно приостановить в любой момент и возобновить позже.",
  ],
  [
    Lock,
    "sky",
    "Контакты под защитой",
    "Ваш телефон и email не публикуются. Родитель видит их только после того, как вы одобрили его заявку.",
  ],
  [
    MessageSquareText,
    "sun",
    "Отзывы от настоящих учеников",
    "Отзыв может оставить только родитель, записанный к вам через сайт. Каждый отзыв проходит проверку, и вы можете на него ответить.",
  ],
  [
    MapPin,
    "sand",
    "Онлайн и в вашем городе",
    "Группа попадает в каталог с поиском по предмету, уровню, городу, расписанию и цене — её находят те, кому она подходит.",
  ],
] as const satisfies readonly (readonly [unknown, Tone, string, string])[];

const steps = [
  [
    "Создайте аккаунт",
    "Выберите тип «Преподаватель», укажите публичное имя и подтвердите email.",
  ],
  [
    "Опишите группу",
    "Предмет, уровень, расписание, цена, число мест. Для публикации нужен ваш контактный телефон — он останется закрытым.",
  ],
  [
    "Отправьте на проверку",
    "Модератор проверяет описание. После одобрения группа появляется в каталоге.",
  ],
  [
    "Принимайте заявки",
    "Одобряйте подходящие заявки и ведите занятия. Раз в месяц — одна ведомость на все ваши группы.",
  ],
] as const;

const questions = [
  [
    "Как и когда платить комиссию?",
    "В кабинете вы отмечаете проведённые и оплаченные занятия. После проверки Synyp выпускает ведомость — одну в месяц на все ваши группы. Вы переводите сумму банковским переводом и сообщаете об этом в кабинете. Оплаты картой на сайте нет.",
  ],
  [
    "Что если занятие отменилось или я вернул деньги?",
    "Отменённые занятия в комиссию не входят. Возврат родителю уменьшает комиссию: разница учитывается в следующей ведомости, а переплата остаётся вашим кредитом на будущие ведомости.",
  ],
  [
    "Ученик ушёл и вернулся. Комиссия будет снова?",
    "Нет. Комиссия считается один раз для ученика в группе. Возвращение в ту же группу новой комиссии не создаёт.",
  ],
  [
    "Можно ли менять цену и расписание?",
    "Да. Изменения проходят проверку, а до её окончания в каталоге остаётся прежняя версия. Для уже записанных учеников цена занятия фиксируется при их первой заявке.",
  ],
  [
    "Как найти учеников быстрее?",
    "Отправьте ссылку на группу в родительские чаты: в кабинете у опубликованной группы есть кнопка «Поделиться в WhatsApp», и в чате появится карточка с названием, временем и ценой. Отметка «Первое занятие бесплатно» тоже помогает: родители находят такие группы отдельной кнопкой. Её удобнее поставить сразу при создании группы — любое изменение условий проходит проверку, а заявки на прежние условия придётся отклонить.",
  ],
  [
    "Родитель может подать заявку без регистрации?",
    "Да: он оставляет имя и телефон с WhatsApp. Телефон вы увидите, когда одобрите заявку, — тогда напишите родителю сами. Статус такой заявки родитель на сайте не видит, а правила комиссии те же, что для зарегистрированных родителей. Если одна семья подала заявку и без регистрации, и из аккаунта, вы увидите одинаковый телефон — оставьте одно участие, лишнее завершите.",
  ],
  [
    "Нужно ли вводить данные детей?",
    "Нет. Synyp не собирает имена, даты рождения и документы детей — ни от вас, ни от родителей.",
  ],
] as const;

export default function ForTeachers() {
  return (
    <Marketplace>
      <section className="flex flex-col items-center gap-5 pt-10 pb-14 text-center sm:pt-14">
        <p className="motion-rise rounded-full bg-card px-4 py-1.5 text-[15px] font-bold text-muted-foreground shadow-sm">
          Преподавателям
        </p>
        <h1 className="motion-rise motion-step-1 max-w-[860px] text-[clamp(2.1rem,5.2vw,3.9rem)] leading-[1.06] font-black tracking-tight">
          Ведите группы. Комиссия — только за{" "}
          <span className="hero-mark text-primary">первую неделю</span> ученика.
        </h1>
        <p className="motion-rise motion-step-2 max-w-[640px] text-lg text-muted-foreground sm:text-xl">
          Synyp приводит родителей в ваши группы. Деньги за занятия вы получаете
          напрямую, а площадке платите один раз за каждого нового ученика.
        </p>
        <div className="motion-rise motion-step-3 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href="/register?role=teacher">
              Создать аккаунт преподавателя
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="#commission">Как считается комиссия</Link>
          </Button>
        </div>
      </section>

      <section
        id="commission"
        className="motion-reveal grid scroll-mt-6 items-center gap-8 rounded-[2.5rem] bg-warm px-5 py-10 sm:px-10 sm:py-14 lg:grid-cols-2"
      >
        <div>
          <h2 className="text-3xl font-black">Сколько это стоит</h2>
          <ul className="mt-5 space-y-3.5 text-[17px]">
            <li className="rounded-2xl bg-mint px-4 py-3 text-mint-ink">
              <strong>До 1 января 2027 года — без комиссии.</strong> За
              учеников, которые впервые подали заявку в вашу группу до этой
              даты, комиссии нет совсем, даже за их январские занятия.
            </li>
            <li>
              <strong>Размещение бесплатно.</strong> Профиль и группы в каталоге
              не стоят ничего.
            </li>
            <li>
              <strong>Комиссия — один раз.</strong> Это стоимость занятий,
              которые новый ученик посетил и оплатил за свои первые семь дней.
            </li>
            <li>
              <strong>Дальше — ноль.</strong> Со второй недели и на всё время
              обучения комиссии нет.
            </li>
            <li>
              <strong>Цену назначаете вы.</strong> Комиссия считается от вашей
              цены занятия, а не от фиксированного тарифа.
            </li>
          </ul>
        </div>
        <div className="motion-lift rounded-[2rem] bg-card p-6 shadow-soft sm:p-8">
          <p className="text-sm font-bold text-primary-ink">Пример</p>
          <p className="mt-1 text-muted-foreground">
            Занятие стоит 3 000 ₸, три занятия в неделю.
          </p>
          <dl className="mt-5 space-y-3 text-[17px]">
            {(
              [
                ["Первая неделя: 3 занятия × 3 000 ₸", "9 000 ₸"],
                ["Вторая неделя и дальше", "0 ₸"],
                ["Ученик ушёл и вернулся в группу", "0 ₸"],
                ["Ученики, которых вы привели сами", "0 ₸"],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="flex items-baseline justify-between gap-4 border-b border-dashed pb-3 last:border-0 last:pb-0"
              >
                <dt>{label}</dt>
                <dd className="shrink-0 text-xl font-black">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-sm text-muted-foreground">
            Комиссия за этого ученика — 9 000 ₸ за всё время его обучения в
            группе.
          </p>
        </div>
      </section>

      <section className="motion-reveal pt-16">
        <h2 className="text-center text-3xl font-black">Чем удобен Synyp</h2>
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {benefits.map(([Icon, tone, title, text]) => (
            <li
              key={title}
              className="motion-lift flex flex-col gap-3 rounded-[1.9rem] bg-card p-7 shadow-soft hover:shadow-md"
            >
              <span
                aria-hidden
                className={`motion-hop grid size-14 place-items-center rounded-[1.25rem] ${tones[tone].bg} ${tones[tone].ink}`}
              >
                <Icon size={28} />
              </span>
              <h3 className="text-xl font-bold">{title}</h3>
              <p className="text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="motion-reveal pt-16">
        <h2 className="text-center text-3xl font-black">Как начать</h2>
        <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([title, text], index) => (
            <li
              key={title}
              className="motion-lift flex flex-col gap-2.5 rounded-[1.9rem] bg-card p-6 shadow-soft hover:shadow-md"
            >
              <span
                aria-hidden
                className="grid size-11 place-items-center rounded-full bg-peach text-lg font-black text-peach-ink"
              >
                {index + 1}
              </span>
              <h3 className="text-lg font-bold">{title}</h3>
              <p className="text-[15px] text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="motion-reveal mx-auto max-w-3xl pt-16">
        <h2 className="text-center text-3xl font-black">Частые вопросы</h2>
        <div className="mt-8 space-y-3">
          {questions.map(([question, answer]) => (
            <details
              key={question}
              className="rounded-3xl bg-card px-6 py-4 shadow-soft"
            >
              <summary className="text-lg font-bold">{question}</summary>
              <p className="mt-3 text-muted-foreground">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="motion-reveal mt-16 flex flex-col items-center gap-4 rounded-[2.5rem] bg-primary px-6 py-12 text-center text-primary-foreground sm:py-14">
        <CalendarCheck aria-hidden size={40} />
        <h2 className="max-w-xl text-[2rem] leading-[1.15] font-black">
          Соберите свою первую группу на Synyp
        </h2>
        <p className="max-w-xl">
          Регистрация занимает несколько минут. Группу можно сохранить как
          черновик и отправить на проверку, когда будете готовы.
        </p>
        <Button asChild variant="light" size="lg" className="mt-2">
          <Link href="/register?role=teacher">Стать преподавателем</Link>
        </Button>
      </section>
    </Marketplace>
  );
}

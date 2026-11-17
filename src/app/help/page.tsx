import Link from "next/link";
import { Marketplace } from "@/components/catalog/marketplace";
import { supportEmail } from "@/lib/support";
import { settings } from "@/modules/auth/settings";
import { publicMetadata } from "@/modules/catalog/seo";

export const dynamic = "force-dynamic";
export const generateMetadata = () =>
  publicMetadata(
    "Помощь: что делать при ошибке",
    "Что означают сообщения об ошибках на synyp.kz, что делать в каждом случае и куда обратиться, если не помогло.",
    "/help",
  );

export default function Help() {
  const email = supportEmail();
  const origin = settings().origin;
  const cases: [string, React.ReactNode][] = [
    [
      "«Запрос отклонён: сайт открыт не по основному адресу»",
      <>
        Сайт принимает формы только со своего основного адреса:{" "}
        <strong>{origin}</strong>. Так он защищается от поддельных запросов с
        чужих страниц. Ошибка появляется, если страница открыта по другому
        адресу — например, <code>localhost</code> вместо <code>127.0.0.1</code>,
        по старой закладке или через сохранённую копию. Откройте адрес выше и
        повторите действие.
      </>,
    ],
    [
      "Не приходит письмо для подтверждения email",
      <>
        Проверьте папку «Спам». Затем запросите письмо ещё раз на странице{" "}
        <Link href="/resend-verification">«Повторить письмо»</Link>. Если этот
        email уже зарегистрирован, новое письмо о регистрации не отправляется:
        попробуйте <Link href="/login">войти</Link> или{" "}
        <Link href="/forgot-password">восстановить пароль</Link>.
      </>,
    ],
    [
      "«Не удалось войти»",
      <>
        Проверьте email и пароль и убедитесь, что вы подтвердили email по ссылке
        из письма. Забыли пароль —{" "}
        <Link href="/forgot-password">восстановите его</Link>. Сайт намеренно не
        уточняет, что именно неверно: так нельзя проверить, зарегистрирован ли
        чужой адрес.
      </>,
    ],
    [
      "«Слишком много запросов»",
      <>
        Сработала защита от перебора. Подождите 15 минут и повторите. Данные при
        этом не теряются.
      </>,
    ],
    [
      "«Войдите в аккаунт» на странице, где вы уже вошли",
      <>
        Сессия истекла или вы вышли в другой вкладке.{" "}
        <Link href="/login">Войдите снова</Link> и повторите действие.
      </>,
    ],
    [
      "«Доступ запрещён»",
      <>
        Раздел или действие относится к другой роли либо к чужой записи. У
        аккаунта одна роль — родитель или преподаватель, сменить её нельзя.
        Проверьте в меню аккаунта, под кем вы вошли.
      </>,
    ],
    [
      "«Редакция уже обработана» или просьба обновить страницу",
      <>
        Пока страница была открыта, данные изменились — например, заявку уже
        рассмотрели. Обновите страницу, чтобы увидеть актуальное состояние.
      </>,
    ],
    [
      "«Операция временно недоступна» или «Не удалось выполнить действие»",
      <>
        Сбой на стороне сайта. Подождите несколько минут и повторите. Если
        ошибка остаётся, напишите в поддержку.
      </>,
    ],
  ];
  return (
    <Marketplace>
      <div className="mx-auto max-w-3xl py-10 [&_a]:font-semibold [&_a]:text-primary-ink [&_a]:underline">
        <h1 className="text-4xl font-black">Помощь</h1>
        <p className="mt-4 text-lg text-muted-foreground">
          Что означают сообщения об ошибках и что делать в каждом случае.
        </p>
        <div className="mt-8 space-y-3">
          {cases.map(([title, text]) => (
            <section
              key={title}
              className="rounded-3xl bg-card px-6 py-5 shadow-soft"
            >
              <h2 className="text-lg font-bold">{title}</h2>
              <p className="mt-2 text-muted-foreground">{text}</p>
            </section>
          ))}
        </div>
        <section className="mt-10 rounded-3xl bg-warm px-6 py-6">
          <h2 className="text-2xl font-black">Если не помогло</h2>
          {email ? (
            <p className="mt-3">
              Напишите на <a href={`mailto:${email}`}>{email}</a>.
            </p>
          ) : (
            <p className="mt-3">Адрес поддержки пока не указан.</p>
          )}
          <p className="mt-3">В письме укажите:</p>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            <li>что вы делали и на какой странице;</li>
            <li>текст ошибки целиком;</li>
            <li>дату и время, когда она появилась.</li>
          </ul>
          <p className="mt-3 text-muted-foreground">
            Не присылайте пароль и коды подтверждения: поддержка их не
            запрашивает.
          </p>
        </section>
      </div>
    </Marketplace>
  );
}

import Link from "next/link";
import { Marketplace } from "@/components/catalog/marketplace";
import { getI18n } from "@/i18n/server";
import { supportEmail } from "@/lib/support";
import { settings } from "@/modules/auth/settings";
import { publicMetadata } from "@/modules/catalog/seo";
import { rich } from "@/i18n/rich";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const { t } = await getI18n();
  return publicMetadata(
    t("Помощь: что делать при ошибке"),
    t(
      "Что означают сообщения об ошибках на synyp.kz, что делать в каждом случае и куда обратиться, если не помогло.",
    ),
    "/help",
  );
}

export default async function Help() {
  const { t, lp } = await getI18n();
  const email = supportEmail();
  const origin = settings().origin;
  const cases: [string, React.ReactNode][] = [
    [
      t("«Запрос отклонён: сайт открыт не по основному адресу»"),
      rich(
        t(
          "Сайт принимает формы только со своего основного адреса: {origin}. Так он защищается от поддельных запросов с чужих страниц. Ошибка появляется, если страница открыта по другому адресу — например, {localhost} вместо {loopback}, по старой закладке или через сохранённую копию. Откройте адрес выше и повторите действие.",
        ),
        {
          origin: <strong>{origin}</strong>,
          localhost: <code>localhost</code>,
          loopback: <code>127.0.0.1</code>,
        },
      ),
    ],
    [
      t("Не приходит письмо для подтверждения email"),
      rich(
        t(
          "Проверьте папку «Спам». Затем запросите письмо ещё раз на странице {resend}. Если этот email уже зарегистрирован, новое письмо о регистрации не отправляется: попробуйте {login} или {reset}.",
        ),
        {
          resend: (
            <Link href={lp("/resend-verification")}>
              {t("«Повторить письмо»")}
            </Link>
          ),
          login: <Link href={lp("/login")}>{t("войти")}</Link>,
          reset: (
            <Link href={lp("/forgot-password")}>
              {t("восстановить пароль")}
            </Link>
          ),
        },
      ),
    ],
    [
      t("«Не удалось войти»"),
      rich(
        t(
          "Проверьте email и пароль и убедитесь, что вы подтвердили email по ссылке из письма. Забыли пароль — {reset}. Сайт намеренно не уточняет, что именно неверно: так нельзя проверить, зарегистрирован ли чужой адрес.",
        ),
        {
          reset: (
            <Link href={lp("/forgot-password")}>{t("восстановите его")}</Link>
          ),
        },
      ),
    ],
    [
      t("«Слишком много запросов»"),
      t(
        "Сработала защита от перебора. Подождите 15 минут и повторите. Данные при этом не теряются.",
      ),
    ],
    [
      t("«Войдите в аккаунт» на странице, где вы уже вошли"),
      rich(
        t(
          "Сессия истекла или вы вышли в другой вкладке. {login} и повторите действие.",
        ),
        { login: <Link href={lp("/login")}>{t("Войдите снова")}</Link> },
      ),
    ],
    [
      t("«Доступ запрещён»"),
      t(
        "Раздел или действие относится к другой роли либо к чужой записи. У аккаунта одна роль — родитель или преподаватель, сменить её нельзя. Проверьте в меню аккаунта, под кем вы вошли.",
      ),
    ],
    [
      t("«Редакция уже обработана» или просьба обновить страницу"),
      t(
        "Пока страница была открыта, данные изменились — например, заявку уже рассмотрели. Обновите страницу, чтобы увидеть актуальное состояние.",
      ),
    ],
    [
      t("«Операция временно недоступна» или «Не удалось выполнить действие»"),
      t(
        "Сбой на стороне сайта. Подождите несколько минут и повторите. Если ошибка остаётся, напишите в поддержку.",
      ),
    ],
  ];
  return (
    <Marketplace>
      <div className="mx-auto max-w-3xl py-10 [&_a]:font-semibold [&_a]:text-primary-ink [&_a]:underline">
        <h1 className="text-4xl font-black">{t("Помощь")}</h1>
        <p className="mt-4 text-lg text-muted-foreground">
          {t("Что означают сообщения об ошибках и что делать в каждом случае.")}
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
          <h2 className="text-2xl font-black">{t("Если не помогло")}</h2>
          {email ? (
            <p className="mt-3">
              {rich(t("Напишите на {email}."), {
                email: <a href={`mailto:${email}`}>{email}</a>,
              })}
            </p>
          ) : (
            <p className="mt-3">{t("Адрес поддержки пока не указан.")}</p>
          )}
          <p className="mt-3">{t("В письме укажите:")}</p>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            <li>{t("что вы делали и на какой странице;")}</li>
            <li>{t("текст ошибки целиком;")}</li>
            <li>{t("дату и время, когда она появилась.")}</li>
          </ul>
          <p className="mt-3 text-muted-foreground">
            {t(
              "Не присылайте пароль и коды подтверждения: поддержка их не запрашивает.",
            )}
          </p>
        </section>
      </div>
    </Marketplace>
  );
}

import { getI18n } from "@/i18n/server";
import { paymentPurpose } from "@/modules/finance/payment-code";
import { CopyButton } from "./copy-button";

/** Как перевести комиссию по одной ведомости и что написать в назначении платежа. */
export async function PaymentSteps({
  statement,
  amount,
}: {
  statement: { id: string; billingMonth: string };
  amount: string;
}) {
  const { t } = await getI18n();
  const purpose = paymentPurpose(statement);
  return (
    <section
      data-testid="payment-steps"
      className="my-4 rounded-xl bg-muted p-4 text-sm"
    >
      <h4 className="text-base font-bold">{t("Как оплатить")}</h4>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        <li>
          {t("Переведите {amount} на счёт Synyp по реквизитам выше.", {
            amount,
          })}
        </li>
        <li>
          {t("В назначении или комментарии к переводу напишите:")}
          <span className="my-2 flex flex-wrap items-center gap-2">
            <strong
              data-testid="payment-purpose"
              className="rounded-lg bg-card px-3 py-2 text-base break-words select-all"
            >
              {purpose}
            </strong>
            <CopyButton text={purpose} />
          </span>
          {t("По этому коду мы поймём, какую ведомость вы оплатили.")}
        </li>
        <li>
          {t(
            "После перевода сообщите о нём в форме ниже: укажите сумму и дату.",
          )}
        </li>
        <li>
          {t(
            "Мы сверим поступление с банком и закроем ведомость в ближайшее время. Повторно переводить не нужно.",
          )}
        </li>
      </ol>
    </section>
  );
}

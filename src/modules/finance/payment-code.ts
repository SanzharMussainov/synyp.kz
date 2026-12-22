// Код ведомости для назначения банковского платежа: первые 8 знаков её идентификатора.
// По нему администратор находит ведомость, за которую пришли деньги.
export const paymentCode = (statementId: string) =>
  statementId.slice(0, 8).toUpperCase();

// i18n-ignore-start: назначение платежа одинаково на обоих языках сайта — его читает
// администратор в банковской выписке.
export const paymentPurpose = (statement: {
  id: string;
  billingMonth: string;
}) =>
  `Комиссия Synyp ${statement.billingMonth}, код ${paymentCode(statement.id)}`;
// i18n-ignore-end

/** The code from a pasted payment purpose or typed alone; null when there is none. */
export const readPaymentCode = (text: string) =>
  /(?<![0-9a-z])[0-9a-f]{8}(?![0-9a-z])/i.exec(text)?.[0].toLowerCase() ?? null;

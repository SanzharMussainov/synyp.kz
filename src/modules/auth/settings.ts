export function settings() {
  const secret = process.env.AUTH_SECRET;
  const origin = process.env.APP_ORIGIN || "http://127.0.0.1:3000";
  if (!secret || secret.length < 32)
    throw new Error("Не настроен AUTH_SECRET (минимум 32 символа).");
  const url = new URL(origin);
  if (
    process.env.DEPLOYMENT_ENV === "production" &&
    (process.env.PRODUCTION_APPROVED !== "yes" ||
      url.protocol !== "https:" ||
      process.env.SITE_URL !== url.origin ||
      !/^[0-9a-f]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY || "") ||
      !/^[0-9a-f]{64}$/i.test(process.env.MAIL_ENCRYPTION_KEY || ""))
  ) {
    // Публичный запуск ожидает проверки deployment и политики хранения.
    throw new Error(
      "Публичный запуск заблокирован до допуска production-окружения и проверки политики хранения.",
    );
  }
  return { secret, origin: url.origin, secure: url.protocol === "https:" };
}

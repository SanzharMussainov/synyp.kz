export function settings() {
  const secret = process.env.AUTH_SECRET;
  const origin = process.env.APP_ORIGIN || "http://127.0.0.1:3000";
  if (!secret || secret.length < 32)
    throw new Error("Не настроен AUTH_SECRET (минимум 32 символа).");
  const url = new URL(origin);
  if (process.env.DEPLOYMENT_ENV === "production") {
    // MFA пока не реализована: public production запрещён независимо от наличия таблицы.
    throw new Error(
      "Публичный запуск заблокирован до реализации и проверки MFA администратора.",
    );
  }
  return { secret, origin: url.origin, secure: url.protocol === "https:" };
}

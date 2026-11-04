export function guard() {
  if (
    process.env.RUN_DB_TESTS !== "1" ||
    !/^postgresql:\/\/synyp_runtime:[a-f0-9]+@127\.0\.0\.1:5434\/synyp_test$/.test(
      process.env.DATABASE_URL || "",
    ) ||
    process.env.APP_ORIGIN !== "http://127.0.0.1:3003"
  )
    throw new Error(
      "E2E разрешён только через npm run test:e2e в изолированной synyp_test:5434.",
    );
}

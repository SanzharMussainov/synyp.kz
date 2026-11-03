export function guard() {
  if (
    process.env.RUN_DB_TESTS !== "1" ||
    process.env.DATABASE_URL !==
      "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test" ||
    process.env.APP_ORIGIN !== "http://127.0.0.1:3003"
  )
    throw new Error(
      "E2E разрешён только через npm run test:e2e в изолированной synyp_test:5434.",
    );
}

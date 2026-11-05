import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { guard } from "./guard";
let child: ChildProcess | undefined;
let ownedContainer: string | undefined;
export async function stopServer() {
  if (ownedContainer) {
    execFileSync("docker", ["rm", "-f", ownedContainer], { stdio: "pipe" });
    ownedContainer = undefined;
  }
  if (child && child.exitCode === null) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
  child = undefined;
}
export async function startServer(demo = true) {
  guard();
  await stopServer();
  // Never reuse or kill somebody else's server.
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(3003, "127.0.0.1", () => probe.close(() => resolve()));
  });
  if (process.env.E2E_USE_RUNTIME_IMAGE === "1") {
    const database = new URL(process.env.DATABASE_URL!);
    database.hostname = "test-db";
    database.port = "5432";
    const env = {
      ...process.env,
      DATABASE_URL: database.href,
      SMTP_HOST: "mailpit",
      CATALOG_DEMO_MODE: String(demo),
    };
    const name = "synyp-e2e-" + randomUUID();
    execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "--name",
        name,
        "--network",
        "toptap-dev_default",
        "-p",
        "127.0.0.1:3003:3000",
        "--read-only",
        "--tmpfs",
        "/tmp",
        "--tmpfs",
        "/app/.next/cache:uid=1000,gid=1000",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        ...[
          "DATABASE_URL",
          "APP_ORIGIN",
          "SITE_URL",
          "AUTH_SECRET",
          "MFA_ENCRYPTION_KEY",
          "MAIL_ENCRYPTION_KEY",
          "DEPLOYMENT_ENV",
          "SMTP_MODE",
          "SMTP_HOST",
          "SMTP_PORT",
          "CATALOG_DEMO_MODE",
        ].flatMap((k) => ["-e", k]),
        process.env.E2E_RUNTIME_IMAGE || "synyp-runtime:44c9b811",
      ],
      { env, stdio: "pipe" },
    );
    ownedContainer = name;
  } else {
    child = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        "3003",
      ],
      {
        env: {
          ...process.env,
          FIXTURE_DATABASE_URL: "",
          TEST_DATABASE_URL: "",
          MIGRATION_DATABASE_URL: "",
          CATALOG_DEMO_MODE: String(demo),
        },
        stdio: "ignore",
        windowsHide: true,
      },
    );

    child.on("error", () => {
      child = undefined;
    });
  }
  for (let i = 0; i < 60; i++) {
    if (child && child.exitCode !== null)
      throw new Error("Тестовый Next.js не запущен.");
    try {
      if ((await fetch("http://127.0.0.1:3003/login")).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Тестовый Next.js не готов.");
}

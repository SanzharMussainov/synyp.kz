import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { guard } from "./guard";
let child: ChildProcess | undefined;
export async function stopServer() {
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
  let failed = false;
  child.on("error", () => {
    failed = true;
  });
  for (let i = 0; i < 60; i++) {
    if (failed || child.exitCode !== null)
      throw new Error("Тестовый Next.js не запущен.");
    try {
      if ((await fetch("http://127.0.0.1:3003/login")).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Тестовый Next.js не готов.");
}

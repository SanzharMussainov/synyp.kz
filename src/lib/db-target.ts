// Classifies a PostgreSQL connection string without ever returning the password.
export type DatabaseTarget = {
  kind: "isolated-test" | "main-local" | "other" | "invalid";
  /** user@host:port/database, safe for logs and console output. */
  label: string;
  database: string;
  /** synyp_test on 127.0.0.1/localhost:5434, the only database tests may reset. */
  loopbackTest: boolean;
};

const loopback = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function classifyDatabase(raw: string | undefined): DatabaseTarget {
  let url: URL;
  try {
    url = new URL(raw ?? "");
  } catch {
    return invalid();
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:")
    return invalid();
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) return invalid();
  const user = decodeURIComponent(url.username) || "?";
  const label = `${user}@${url.hostname}:${url.port || "5432"}/${database}`;
  const loopbackTest =
    database === "synyp_test" &&
    loopback.has(url.hostname) &&
    url.port === "5434";
  if (database === "synyp_test")
    return { kind: "isolated-test", label, database, loopbackTest };
  if (database === "toptap_dev")
    return { kind: "main-local", label, database, loopbackTest: false };
  return { kind: "other", label, database, loopbackTest: false };
}

function invalid(): DatabaseTarget {
  return {
    kind: "invalid",
    label: "не задан или некорректен",
    database: "",
    loopbackTest: false,
  };
}

/** Removes credentials from text that may contain connection strings. */
export function redactConnectionStrings(text: string) {
  return text.replace(/(postgres(?:ql)?:\/\/[^:/@\s]*):[^@\s]*@/gi, "$1:***@");
}

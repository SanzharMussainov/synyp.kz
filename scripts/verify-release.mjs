// No registry upload. Report categories/counts only, never matching bytes.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parse } from "dotenv";
const checked = new Set(),
  matches = new Set();
for (const path of [".env.local", ".env.docker", ".env.migrate.local"]) {
  if (!existsSync(path)) continue;
  for (const [k, v] of Object.entries(parse(readFileSync(path)))) {
    let value = v;
    if (k === "DATABASE_URL" || k === "MIGRATION_DATABASE_URL")
      value = decodeURIComponent(new URL(v).password);
    else if (!/SECRET|PASSWORD|ENCRYPTION_KEY/.test(k)) continue;
    if (value.length >= 8 && !/REPLACE|synthetic-test-only/i.test(value))
      checked.add(value);
  }
}
const bytes = [...checked].map((s) => Buffer.from(s));
function scan(data, where) {
  if (bytes.some((b) => data.includes(b))) matches.add(where + ":local-secret");
  if (
    data.includes(Buffer.from("PRIVATE KEY-----")) &&
    /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{30,}/.test(
      data.toString("latin1"),
    )
  )
    matches.add(where + ":private-key");
}
function suspicious(name) {
  return (
    /(?:^|\/)(?:\.env(?:\..+)?|\.pgpass|id_rsa|id_ed25519|[^/]+\.dump(?:\.gpg)?)$/.test(
      name,
    ) && !name.endsWith(".example")
  );
}
const git = (args) =>
  execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 });
const objects = git(["rev-list", "--objects", "--all"])
  .toString()
  .trim()
  .split("\n");
let blobs = 0;
for (const entry of objects) {
  const [, ...parts] = entry.split(" ");
  const path = parts.join(" ");
  if (!path) continue;
  if (suspicious(path)) matches.add("Git:private-path");
}
const ids = objects.map((l) => l.split(" ")[0]).join("\n") + "\n";
const batch = execFileSync("git", ["cat-file", "--batch"], {
  input: ids,
  maxBuffer: 256 * 1024 * 1024,
});
let i = 0;
while (i < batch.length) {
  const end = batch.indexOf(10, i);
  const [, type, size] = batch.subarray(i, end).toString().split(" ");
  i = end + 1;
  const data = batch.subarray(i, i + Number(size));
  if (type === "blob") {
    scan(data, "Git");
    blobs++;
  }
  i += data.length + 1;
}
for (const path of git(["ls-files", "-co", "--exclude-standard", "-z"])
  .toString()
  .split("\0")
  .filter(Boolean)) {
  if (existsSync(path)) scan(readFileSync(path), "candidate/" + path);
}
const tag = process.argv[2] || "synyp-runtime:phase9";
const archive = execFileSync("docker", ["save", tag], {
  maxBuffer: 512 * 1024 * 1024,
});
function* tar(buf) {
  for (let p = 0; p + 512 <= buf.length;) {
    const h = buf.subarray(p, p + 512);
    if (!h[0]) break;
    const str = (a, b) => h.subarray(a, b).toString().split("\0")[0],
      name = (str(345, 500) ? str(345, 500) + "/" : "") + str(0, 100);
    const n = parseInt(str(124, 136).trim(), 8);
    if (!Number.isSafeInteger(n) || n < 0 || p + 512 + n > buf.length)
      throw Error("Invalid tar");
    yield [name, buf.subarray(p + 512, p + 512 + n)];
    p += 512 + Math.ceil(n / 512) * 512;
  }
}
const files = new Map(tar(archive));
const [manifest] = JSON.parse(files.get("manifest.json"));
scan(files.get(manifest.Config), "image-config");
let packages = 0;
const lock = JSON.parse(readFileSync("package-lock.json")).packages;
const devOnly = new Set(),
  prod = new Set();
for (const [path, pkg] of Object.entries(lock)) {
  const name = path.split("node_modules/").at(-1);
  (pkg.dev ? devOnly : prod).add(name);
}
for (const layer of manifest.Layers) {
  let buf = files.get(layer);
  if (buf[0] === 31 && buf[1] === 139) buf = gunzipSync(buf);
  for (const [path, data] of tar(buf)) {
    scan(data, "image/" + path);
    if (/^app\//.test(path) && suspicious(path))
      matches.add("image:private-path");
    const pkg =
      /^app\/node_modules\/(?:.*\/node_modules\/)?((?:@[^/]+\/)?[^/]+)\/package.json$/.exec(
        path,
      );
    if (pkg) {
      packages++;
      if (
        (devOnly.has(pkg[1]) && !prod.has(pkg[1])) ||
        /^(?:eslint|typescript|tsx|vitest|playwright(?:-core)?|@playwright\/test|prisma)$/.test(
          pkg[1],
        )
      )
        matches.add("image:dev-package:" + pkg[1]);
    }
  }
}
console.log(
  "Git blobs:",
  blobs,
  "local secret values compared:",
  bytes.length,
  "Docker layers:",
  manifest.Layers.length,
  "package manifests:",
  packages,
);
if (!packages || !bytes.length || matches.size) {
  console.error([...matches]);
  process.exitCode = 1;
} else console.log("PASS scoped credential and runtime checks");

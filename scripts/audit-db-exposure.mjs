// Read-only. Secret material travels only in process memory or on stdin.
import { readFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { parse } from "dotenv";
const historical = process.argv.includes("--historical");
const secret = historical
  ? [...(
      execFileSync(
        "git",
        [
          "show",
          "cb67fc65627eb686bb3386cfe5117787f3e17898:docs/PHASE_1_REPORT.md",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      )
    ).matchAll(/POSTGRES_PASSWORD='([^'\r\n]+)'/g)].at(1)?.[1]
  : parse(readFileSync(".env.docker")).POSTGRES_PASSWORD;
if (!secret || /[\r\n]/.test(secret))
  throw Error("Expected a configured single-line local credential");
const git = (args, extra = {}) =>
  execFileSync("git", args, {
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
    ...extra,
  });
const ids = git([
  "rev-list",
  "--objects",
  "--all",
  "--reflog",
  "--no-object-names",
])
  .toString()
  .trim()
  .split(/\s+/);
const data = git(["cat-file", "--batch"], { input: ids.join("\n") + "\n" }),
  found = new Set();
for (let pos = 0; pos < data.length;) {
  const end = data.indexOf(10, pos);
  const [id, type, length] = data.subarray(pos, end).toString().split(" ");
  pos = end + 1;
  const next = pos + Number(length);
  if (type === "blob" && data.subarray(pos, next).includes(Buffer.from(secret)))
    found.add(id);
  pos = next + 1;
}
const tips = git(["ls-remote", "--heads", "--tags", "origin"])
  .toString()
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((l) => l.split(/\s+/));
console.log("Advertised refs:", tips);
for (const commit of git(["rev-list", "--reverse", "--all", "--reflog"])
  .toString()
  .trim()
  .split("\n")) {
  const paths = git(["ls-tree", "-rz", commit])
    .toString()
    .split("\0")
    .filter((entry) => found.has(entry.split("\t")[0].split(" ")[2]))
    .map((s) => s.split("\t")[1]);
  if (paths.length) {
    const refs = tips
      .filter(
        ([id]) =>
          spawnSync("git", ["merge-base", "--is-ancestor", commit, id])
            .status === 0,
      )
      .map(([, ref]) => ref);
    console.log(commit, JSON.stringify(paths), JSON.stringify(refs));
  }
}
const files = spawnSync(
  "rg",
  [
    "--files-with-matches",
    "--null",
    "--hidden",
    "--no-ignore",
    "--text",
    "--fixed-strings",
    "--glob",
    "!.git/**",
    "-f",
    "-",
    ".",
  ],
  { input: secret + "\n", maxBuffer: 16 * 1024 * 1024 },
);
if (![0, 1].includes(files.status)) throw Error("Workspace scan incomplete");
console.log(
  "Workspace paths, including ignored files:",
  files.stdout.toString().split("\0").filter(Boolean),
);

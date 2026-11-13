// Builds the production images from the COMMITTED tree, not from the working folder:
//   npm run release:images
// The build context is `git archive HEAD` (LF line endings, no ignored or untracked
// files, no local env files), so the images and the migration checksums do not depend
// on the Windows working copy. Tags: synyp-runtime:<sha12>, synyp-migrator:<sha12>.
// Afterwards scripts/scan-release-images.mjs checks every image layer for configured
// secret values. Nothing is pushed or deployed.
import { execFileSync, spawnSync } from "node:child_process";

const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (git("status", "--porcelain", "--untracked-files=no"))
  fail(
    "Есть незакоммиченные изменения отслеживаемых файлов: образ собирается только из коммита.",
  );
const revision = git("rev-parse", "HEAD");
const tag = revision.slice(0, 12);
const context = execFileSync("git", ["archive", "--format=tar", "HEAD"], {
  maxBuffer: 512 * 1024 * 1024,
});
const images = [];
for (const target of ["runtime", "migrator"]) {
  const image = `synyp-${target}:${tag}`;
  console.log(`Сборка ${image} из ${revision} …`);
  const build = spawnSync(
    "docker",
    [
      "--context",
      "desktop-linux",
      "build",
      "--file",
      "Dockerfile.production",
      "--target",
      target,
      "--label",
      `org.opencontainers.image.revision=${revision}`,
      "--tag",
      image,
      "-",
    ],
    {
      input: context,
      stdio: ["pipe", "inherit", "inherit"],
      windowsHide: true,
    },
  );
  if (build.status !== 0) fail(`Сборка ${image} не удалась.`);
  images.push(image);
}
const scan = spawnSync(
  process.execPath,
  ["scripts/scan-release-images.mjs", ...images],
  {
    stdio: "inherit",
    windowsHide: true,
  },
);
if (scan.status !== 0) fail("Проверка слоёв образов на секреты не пройдена.");
for (const image of images)
  console.log(
    image,
    execFileSync(
      "docker",
      [
        "--context",
        "desktop-linux",
        "image",
        "inspect",
        "--format",
        "{{.Id}}",
        image,
      ],
      { encoding: "utf8" },
    ).trim(),
  );
console.log(
  "PASS: образы собраны из коммита и проверены. Ничего не отправлено.",
);

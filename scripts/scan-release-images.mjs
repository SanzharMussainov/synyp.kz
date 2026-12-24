// Walk individual saved-image layers including deleted files. Never print matches.
import { execFileSync } from "node:child_process";
import {
  openSync,
  closeSync,
  readSync,
  existsSync,
  readFileSync,
  mkdtempSync,
  unlinkSync,
  rmdirSync,
  createReadStream,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createGunzip } from "node:zlib";
import { parse } from "dotenv";

import { scanBytes, scanLayer } from "./image-layer-scan.mjs";

const values = new Set();
for (const p of [".env.local", ".env.docker", ".env.migrate.local"]) {
  if (!existsSync(p)) continue;
  for (const [k, v] of Object.entries(parse(readFileSync(p)))) {
    const value = ["DATABASE_URL", "MIGRATION_DATABASE_URL"].includes(k)
      ? decodeURIComponent(new URL(v).password)
      : /SECRET|PASSWORD|ENCRYPTION_KEY/.test(k)
        ? v
        : "";
    if (value.length >= 8 && !/REPLACE|synthetic-test-only/i.test(value))
      values.add(value);
  }
}
const needles = [...values].map((v) => Buffer.from(v));
if (!needles.length) throw Error("No configured comparison material");
const images = process.argv.slice(2);
for (const image of images.length
  ? images
  : ["synyp-runtime:44c9b811", "synyp-migrator:44c9b811"]) {
  if (!/^synyp-(runtime|migrator|operator):[A-Za-z0-9_.-]+$/.test(image))
    throw Error("Expected a local Synyp image tag");
  const dir = mkdtempSync(join(tmpdir(), "synyp-image-check-")),
    archive = join(dir, "image.tar");
  let fd;
  try {
    execFileSync("docker", ["save", "-o", archive, image], { stdio: "pipe" });
    fd = openSync(archive, "r");
    const content = new Map(),
      header = Buffer.alloc(512);
    for (let pos = 0; readSync(fd, header, 0, 512, pos) === 512 && header[0];) {
      const name = header.subarray(0, 100).toString().split("\0")[0],
        size = parseInt(header.subarray(124, 136).toString().trim(), 8);
      if (!Number.isSafeInteger(size)) throw Error("Invalid image archive");
      content.set(name, { start: pos + 512, size });
      pos += 512 + Math.ceil(size / 512) * 512;
    }
    const read = (name) => {
      const { start, size } = content.get(name),
        b = Buffer.alloc(size);
      readSync(fd, b, 0, size, start);
      return b;
    };
    const [manifest] = JSON.parse(read("manifest.json"));
    const findings = new Set(),
      known = new Set();
    let files = 0;
    scanBytes(read(manifest.Config), "image config", needles, findings);
    for (const layer of manifest.Layers) {
      const { start, size } = content.get(layer);
      const prefix = Buffer.alloc(2);
      readSync(fd, prefix, 0, 2, start);
      const stream = createReadStream(archive, {
        start,
        end: start + size - 1,
      });
      const decoded =
        prefix[0] === 31 && prefix[1] === 139
          ? stream.pipe(createGunzip())
          : stream;
      files += await scanLayer(decoded, { needles, findings, known });
    }
    console.log(
      image,
      manifest.Layers.length,
      "layers",
      files,
      "entries",
      needles.length,
      "configured values; findings:",
      [...findings],
      "known system files:",
      [...known],
    );
    if (findings.size) process.exitCode = 1;
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(archive)) unlinkSync(archive);
    rmdirSync(dir);
  }
}

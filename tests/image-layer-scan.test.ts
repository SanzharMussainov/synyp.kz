import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { KNOWN_SYSTEM_FILES, scanLayer } from "../scripts/image-layer-scan.mjs";

// Assembled here so that the repository itself holds no text that looks like a key.
const key = `-----BEGIN ${"PRIVATE"} KEY-----\n${"QUJD".repeat(16)}\n`;
const secret = "synthetic-configured-secret";
const library = "usr/lib/x86_64-linux-gnu/libgnutls.so.30.34.3";
const original = Buffer.from("ELF" + "\0".repeat(3000) + key + "end");
const sha256 = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

const entry = (path: string, data: Buffer) => {
  const header = Buffer.alloc(512);
  header.write(path, 0);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  return Buffer.concat([
    header,
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
};
async function scan(files: [string, Buffer][], step = 700) {
  const tar = Buffer.concat([
    ...files.map(([path, data]) => entry(path, data)),
    Buffer.alloc(1024),
  ]);
  const blocks: Buffer[] = [];
  for (let i = 0; i < tar.length; i += step)
    blocks.push(tar.subarray(i, i + step));
  const findings = new Set<string>(),
    known = new Set<string>();
  const count = await scanLayer(blocks, {
    needles: [Buffer.from(secret)],
    findings,
    known,
    knownFiles: new Map([[library, sha256(original)]]),
  });
  return { count, findings: [...findings], known: [...known] };
}

describe("release image scan", () => {
  it.each([64, 700, 1 << 20])(
    "accepts only the original system library (blocks of %i bytes)",
    async (step) => {
      expect(await scan([[library, original]], step)).toEqual({
        count: 1,
        findings: [],
        known: [library],
      });
    },
  );
  it("stops on the same library with any change", async () => {
    const changed = Buffer.concat([original, Buffer.from("x")]);
    const result = await scan([[library, changed]]);
    expect(result.findings).toEqual(["PEM marker in " + library]);
    expect(result.known).toEqual([]);
  });
  it("stops on the same contents under another path", async () => {
    const result = await scan([["app/key.bin", original]]);
    expect(result.findings).toEqual(["PEM marker in app/key.bin"]);
  });
  it("keeps looking at the files next to the library", async () => {
    const result = await scan([
      ["app/a.pem", Buffer.from(key)],
      [library, original],
      ["app/b.pem", Buffer.from(key)],
      ["app/.env", Buffer.from("A=1")],
      ["app/readme", Buffer.from("text")],
    ]);
    expect(result.count).toBe(5);
    expect(result.findings).toEqual([
      "PEM marker in app/a.pem",
      "PEM marker in app/b.pem",
      "sensitive filename app/.env",
    ]);
  });
  it("finds a configured secret even inside a known file", async () => {
    const data = Buffer.from(key + secret);
    const findings = new Set<string>();
    await scanLayer([entry(library, data), Buffer.alloc(1024)], {
      needles: [Buffer.from(secret)],
      findings,
      known: new Set(),
      knownFiles: new Map([[library, sha256(data)]]),
    });
    expect([...findings]).toEqual(["configured secret in " + library]);
  });
  it("rejects a layer cut short", async () => {
    await expect(
      scanLayer([entry(library, original)], {
        needles: [Buffer.from(secret)],
        findings: new Set(),
        known: new Set(),
      }),
    ).rejects.toThrow("Incomplete layer inspection");
  });
  it("knows exactly one system file", () => {
    expect([...KNOWN_SYSTEM_FILES.keys()]).toEqual([library]);
    expect(KNOWN_SYSTEM_FILES.get(library)).toMatch(/^[0-9a-f]{64}$/);
  });
});

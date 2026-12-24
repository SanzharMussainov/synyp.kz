// Looks for configured secret values, private keys and secret file names in one image
// layer (a tar stream). Used by scripts/scan-release-images.mjs. Never prints matches.
import { createHash } from "node:crypto";

// System files that carry a published sample key of their own (owner's decision of
// 24 December 2026). The exception holds only for this path AND these exact contents, and
// only for the private key rule: configured secrets are still looked for inside the file.
// When Debian updates the package the hash changes and the scan stops again: compare the
// new file with the signed Debian package first (docs/DEPLOY_PRODUCTION.md, раздел 5).
export const KNOWN_SYSTEM_FILES = new Map([
  // libgnutls30 3.7.9-2+deb12u7, Debian 12 (bookworm), amd64: self-test keys of the library.
  [
    "usr/lib/x86_64-linux-gnu/libgnutls.so.30.34.3",
    "779b25d20249988bea2c1aa6bbeb218f5ae7ea8a9d30ce4f54ea37372965cc4b",
  ],
]);

const hasPrivateKey = (chunk) =>
  chunk.includes(Buffer.from("PRIVATE KEY-----")) &&
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{30,}/.test(
    chunk.toString("latin1"),
  );

const scanSecrets = (chunk, path, needles, findings) => {
  if (needles.some((n) => chunk.includes(n)))
    findings.add("configured secret in " + path);
};

export function scanBytes(chunk, path, needles, findings) {
  scanSecrets(chunk, path, needles, findings);
  if (hasPrivateKey(chunk)) findings.add("PEM marker in " + path);
}

export async function scanLayer(
  decoded,
  { needles, findings, known, knownFiles = KNOWN_SYSTEM_FILES },
) {
  const overlap = Math.max(256, ...needles.map((b) => b.length));
  let pending = Buffer.alloc(0),
    left = 0,
    pad = 0,
    tail = Buffer.alloc(0),
    path = "",
    hash = null,
    privateKey = false,
    files = 0,
    ended = false;
  for await (const block of decoded) {
    let chunk = pending.length ? Buffer.concat([pending, block]) : block;
    pending = Buffer.alloc(0);
    while (chunk.length) {
      if (ended) break;
      if (left) {
        const n = Math.min(left, chunk.length),
          part = chunk.subarray(0, n),
          bytes = Buffer.concat([tail, part]);
        scanSecrets(bytes, path, needles, findings);
        privateKey ||= hasPrivateKey(bytes);
        hash?.update(part);
        tail = Buffer.from(bytes.subarray(-overlap));
        left -= n;
        chunk = chunk.subarray(n);
        // The whole file has been read: only now is it known whether it is the original.
        if (!left && privateKey) {
          if (hash && hash.digest("hex") === knownFiles.get(path))
            known.add(path);
          else findings.add("PEM marker in " + path);
        }
        continue;
      }
      if (pad) {
        const n = Math.min(pad, chunk.length);
        pad -= n;
        chunk = chunk.subarray(n);
        continue;
      }
      if (chunk.length < 512) {
        pending = Buffer.from(chunk);
        break;
      }
      const h = chunk.subarray(0, 512);
      chunk = chunk.subarray(512);
      if (!h[0]) {
        ended = true;
        break;
      }
      const str = (a, b) => h.subarray(a, b).toString().split("\0")[0];
      path = (str(345, 500) ? str(345, 500) + "/" : "") + str(0, 100);
      left = parseInt(str(124, 136).trim(), 8);
      if (!Number.isSafeInteger(left) || left < 0) throw Error("Invalid layer");
      pad = (512 - (left % 512)) % 512;
      tail = Buffer.alloc(0);
      hash = knownFiles.has(path) ? createHash("sha256") : null;
      privateKey = false;
      files++;
      if (
        /(?:^|\/)(?:\.env(?:\..+)?|\.pgpass|id_rsa|id_ed25519)$/.test(path) &&
        !path.endsWith(".example")
      )
        findings.add("sensitive filename " + path);
    }
  }
  if (!ended || left || pad || !files)
    throw Error("Incomplete layer inspection");
  return files;
}

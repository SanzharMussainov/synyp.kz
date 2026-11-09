import { createHmac, randomBytes } from "node:crypto";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newSecret() {
  let bits = "",
    out = "";
  for (const n of randomBytes(20)) bits += n.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5)
    out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
/** Raw key bytes of a base32 authenticator secret (RFC 4648, no padding). */
export function decodeSecret(secret: string) {
  const bits = [...secret]
    .map((c) => {
      const n = alphabet.indexOf(c);
      if (n < 0) throw Error("Invalid base32 secret");
      return n.toString(2).padStart(5, "0");
    })
    .join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}
export function totp(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", decodeSecret(secret)).update(counter).digest();
  return ((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, "0");
}

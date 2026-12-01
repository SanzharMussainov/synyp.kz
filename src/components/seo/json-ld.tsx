import { headers } from "next/headers";

// Line and paragraph separators (U+2028, U+2029) are escaped too.
const separators = new RegExp(
  `[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`,
  "g",
);

/**
 * Structured data for search engines (schema.org JSON-LD). The script is a data block
 * and never runs, but it still carries the nonce of this response, like every script
 * of the page (src/proxy.ts). "<" is escaped, so text from listings cannot close the
 * element.
 */
export async function JsonLd({ data }: { data: object }) {
  const policy = (await headers()).get("content-security-policy") ?? "";
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  const json = JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(
      separators,
      (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
    );
  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}

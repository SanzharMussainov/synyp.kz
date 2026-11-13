import { expect, it } from "vitest";
import { contentSecurityPolicy } from "@/proxy";

it("CSP allows only nonce scripts in production and eval only in development", () => {
  const production = contentSecurityPolicy("synthetic-nonce", false);
  expect(production).toContain(
    "script-src 'self' 'nonce-synthetic-nonce' 'strict-dynamic'",
  );
  expect(production).not.toContain("unsafe-eval");
  for (const directive of [
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "connect-src 'self'",
  ])
    expect(production).toContain(directive);
  expect(contentSecurityPolicy("n", true)).toContain("'unsafe-eval'");
});

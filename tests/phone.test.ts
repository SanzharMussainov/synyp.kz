import { expect, it } from "vitest";
import {
  phoneSchema,
  hasContactPhone,
  normalizePhone,
  formatPhone,
} from "../src/modules/auth/phone";
it.each([
  "77000000095",
  "87000000095",
  "+77000000095",
  "8 (700) 000-00-95",
  "+7 (700) 000-00-95",
])("normalizes KZ %s", (value) => {
  expect(phoneSchema.parse(value)).toBe("+77000000095");
  expect(formatPhone(value)).toBe("+7 7000000095");
});
it("preserves explicit international countries and rejects ambiguous implicit ones", () => {
  expect(normalizePhone("+7 916 123-45-67")).toBe("+79161234567");
  expect(normalizePhone("89161234567")).toBeNull();
  expect(normalizePhone("79161234567")).toBeNull();
  expect(normalizePhone("+44 20 7946 0123")).toBe("+442079460123");
  expect(normalizePhone("442079460123")).toBeNull();
});
it("rejects invalid, multiple and incomplete numbers without extracting substrings", () => {
  for (const value of [
    "123",
    "+7",
    "call +77000000001",
    "+00000000000",
    "+70000000000",
    "7700000009",
    "++77000000095",
    "+77000000095 +77000000096",
    "77000000095 ext 1",
  ]) {
    expect(normalizePhone(value)).toBeNull();
    expect(hasContactPhone(value)).toBe(false);
  }
  expect(hasContactPhone(null)).toBe(false);
  expect(phoneSchema.parse("")).toBe("");
});

import { expect, it } from "vitest";
import { phoneSchema, hasContactPhone } from "../src/modules/auth/phone";
it("нормализует международный телефон и отвергает неполные номера", () => {
  expect(phoneSchema.parse("+7 (700) 000-00-01")).toBe("+77000000001");
  expect(phoneSchema.parse("+44 20 7946 0123")).toBe("+442079460123");
  for (const invalid of [
    "123",
    "+7",
    "call +77000000001",
    "+00000000000",
    "77000000001",
  ])
    expect(hasContactPhone(invalid)).toBe(false);
  expect(hasContactPhone(null)).toBe(false);
});

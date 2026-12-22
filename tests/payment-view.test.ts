import { expect, it } from "vitest";
import {
  matchesPaymentFilter,
  paymentView,
} from "../src/modules/finance/payment-view";
it("статусы платежа используют подтверждённый остаток, учитывают спор и отмену", () => {
  const base = {
    cancelled: false,
    disputed: false,
    dueTiyn: 900000n,
    paidTiyn: 0n,
  };
  expect(paymentView(base).key).toBe("pending");
  expect(
    paymentView({ ...base, paidTiyn: 300000n, dueTiyn: 600000n }).key,
  ).toBe("partial");
  expect(paymentView({ ...base, paidTiyn: 900000n, dueTiyn: 0n }).key).toBe(
    "paid",
  );
  expect(paymentView({ ...base, disputed: true }).key).toBe("disputed");
  expect(paymentView({ ...base, cancelled: true, dueTiyn: 0n }).key).toBe(
    "history",
  );
});
it("история платежей содержит переводы и зачёты, ожидающий пустой счёт остаётся в ожидании", async () => {
  const statement = {
    cancelled: false,
    disputed: false,
    dueTiyn: 900000n,
    paidTiyn: 0n,
    amountTiyn: 900000n,
    transfers: [],
  };
  expect(matchesPaymentFilter(statement, "history")).toBe(false);
  expect(
    matchesPaymentFilter({ ...statement, transfers: [{}] }, "history"),
  ).toBe(true);
  expect(
    matchesPaymentFilter({ ...statement, paidTiyn: 100n }, "partial"),
  ).toBe(true);
});
import {
  paymentCode,
  paymentPurpose,
  readPaymentCode,
} from "@/modules/finance/payment-code";

it("код из назначения платежа читается обратно, месяц и посторонние числа кодом не считаются", () => {
  const id = "1a2b3c4d-0000-4000-8000-000000000000";
  expect(paymentCode(id)).toBe("1A2B3C4D");
  expect(readPaymentCode(paymentPurpose({ id, billingMonth: "2027-01" }))).toBe(
    "1a2b3c4d",
  );
  expect(readPaymentCode("synyp 1A2B3C4D спасибо")).toBe("1a2b3c4d");
  for (const text of [
    "",
    "Комиссия Synyp 2027-01",
    "123456789012",
    "x1a2b3c4d",
  ])
    expect(readPaymentCode(text)).toBeNull();
});

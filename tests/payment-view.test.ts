import { expect, it } from "vitest";
import { paymentView } from "../src/modules/finance/payment-view";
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
  const { matchesPaymentFilter } =
    await import("../src/modules/finance/payment-view");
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

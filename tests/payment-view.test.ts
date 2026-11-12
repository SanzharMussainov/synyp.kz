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

import { msg } from "@/i18n/core";

// Подпись статуса переводится при выводе: t(paymentView(s).label).
export function paymentView(statement: {
  cancelled: boolean;
  disputed: boolean;
  dueTiyn: bigint;
  paidTiyn: bigint;
}) {
  if (statement.cancelled)
    return { key: "history", label: msg("Отменена"), tone: "neutral" as const };
  if (statement.disputed)
    return {
      key: "disputed",
      label: msg("Открыт спор"),
      tone: "danger" as const,
    };
  if (statement.dueTiyn === 0n)
    return {
      key: "paid",
      label: msg("Оплачено / зачтено"),
      tone: "success" as const,
    };
  if (statement.paidTiyn > 0n)
    return {
      key: "partial",
      label: msg("Частично оплачено"),
      tone: "pending" as const,
    };
  return {
    key: "pending",
    label: msg("Ожидает оплаты"),
    tone: "pending" as const,
  };
}

export function matchesPaymentFilter(
  statement: Parameters<typeof paymentView>[0] & {
    transfers: unknown[];
    amountTiyn: bigint;
  },
  filter: string,
) {
  if (filter === "all") return true;
  if (filter === "history")
    return (
      statement.transfers.length > 0 ||
      statement.paidTiyn > 0n ||
      statement.amountTiyn < 0n ||
      statement.cancelled
    );
  return paymentView(statement).key === filter;
}

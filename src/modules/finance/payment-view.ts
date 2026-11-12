export function paymentView(statement: {
  cancelled: boolean;
  disputed: boolean;
  dueTiyn: bigint;
  paidTiyn: bigint;
}) {
  if (statement.cancelled)
    return { key: "history", label: "Отменена", tone: "neutral" as const };
  if (statement.disputed)
    return { key: "disputed", label: "Открыт спор", tone: "danger" as const };
  if (statement.dueTiyn === 0n)
    return {
      key: "paid",
      label: "Оплачено / зачтено",
      tone: "success" as const,
    };
  if (statement.paidTiyn > 0n)
    return {
      key: "partial",
      label: "Частично оплачено",
      tone: "pending" as const,
    };
  return { key: "pending", label: "Ожидает оплаты", tone: "pending" as const };
}

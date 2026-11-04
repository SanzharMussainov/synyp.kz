export function parseMoney(value: string): bigint {
  if (!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(value))
    throw new Error("Некорректная сумма.");
  const [whole, fraction = ""] = value.replace(",", ".").split(".");
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export function money(value: bigint | string) {
  const n = BigInt(value),
    abs = n < 0n ? -n : n;
  return `${n < 0n ? "−" : ""}${(abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${(abs % 100n).toString().padStart(2, "0")} ₸`;
}
export type InputEvent = {
  id: string;
  relationshipId: string;
  serviceMonth: string;
  kind: "PAYMENT" | "REFUND" | "REVERSAL";
  amountTiyn: bigint;
  originalId: string | null;
};
export type Terms = {
  id: string;
  commissionRateBps: number | null;
  qualifyingMonthLimit: number | null;
};
export type Allocation = {
  relationshipId: string;
  serviceMonth: string;
  netTiyn: bigint;
  targetTiyn: bigint;
  rateBps: number;
  monthLimit: number;
  qualifyingPosition: number | null;
  eventIds: string[];
};
export function calculate(events: InputEvent[], terms: Terms[]): Allocation[] {
  const byId = new Map(events.map((e) => [e.id, e])),
    nets = new Map<string, Map<string, { net: bigint; ids: string[] }>>();
  for (const e of events) {
    let sign = e.kind === "PAYMENT" ? 1n : -1n;
    if (e.kind === "REVERSAL") {
      const original = byId.get(e.originalId || "");
      if (!original || original.kind === "REVERSAL")
        throw new Error("Неверная ссылка коррекции.");
      sign = original.kind === "PAYMENT" ? -1n : 1n;
    }
    const months = nets.get(e.relationshipId) || new Map();
    const item = months.get(e.serviceMonth) || { net: 0n, ids: [] };
    item.net += sign * e.amountTiyn;
    item.ids.push(e.id);
    months.set(e.serviceMonth, item);
    nets.set(e.relationshipId, months);
  }
  const result: Allocation[] = [];
  for (const term of terms) {
    if (term.commissionRateBps === null || term.qualifyingMonthLimit === null)
      continue;
    let position = 0;
    for (const [month, item] of [
      ...(nets.get(term.id) ||
        new Map<string, { net: bigint; ids: string[] }>()),
    ].sort(([a], [b]) => a.localeCompare(b))) {
      if (item.net < 0n) throw new Error("Возврат превышает оплату.");
      const rank = item.net > 0n ? ++position : null;
      result.push({
        relationshipId: term.id,
        serviceMonth: month,
        netTiyn: item.net,
        targetTiyn:
          rank !== null && rank <= term.qualifyingMonthLimit
            ? (item.net * BigInt(term.commissionRateBps) + 5000n) / 10000n
            : 0n,
        rateBps: term.commissionRateBps,
        monthLimit: term.qualifyingMonthLimit,
        qualifyingPosition: rank,
        eventIds: events
          .filter((e) => e.relationshipId === term.id)
          .map((e) => e.id)
          .sort(),
      });
    }
  }
  return result;
}

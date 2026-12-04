export type SearchParams = Record<string, string | string[] | undefined>;
export type CatalogFilters = {
  q: string;
  subject: string;
  category: string;
  city: string;
  level: string;
  exam: string;
  language: string;
  format: "" | "ONLINE" | "OFFLINE";
  weekday: string;
  time: "" | "morning" | "afternoon" | "evening";
  minPrice: string;
  maxPrice: string;
  seats: boolean;
  /** Только группы с бесплатным первым занятием. */
  trial: boolean;
  sort: "latest" | "price-asc" | "price-desc" | "start";
  page: number;
  invalid: boolean;
};
export const PAGE_SIZE = 6;
// Метки рекламы и соцсетей (utm_*, fbclid и т. п.) к ссылке добавляют снаружи: страницы
// их не читают и не считают ошибкой, а canonical строится без них.
const TRACKING = new Set([
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "dclid",
  "msclkid",
  "yclid",
  "ysclid",
  "ttclid",
  "igshid",
  "_openstat",
]);
export function isTrackingParam(key: string) {
  return /^utm_[a-z0-9_]+$/i.test(key) || TRACKING.has(key.toLowerCase());
}
export function withoutTracking(params: SearchParams = {}): SearchParams {
  return Object.fromEntries(
    Object.entries(params).filter(([key]) => !isTrackingParam(key)),
  );
}
export function tiyn(value: string): bigint | null {
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.replace(",", ".").split(".");
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export function parseFilters(query: SearchParams = {}): CatalogFilters {
  const params = withoutTracking(query);
  let invalid = Object.values(params).some(Array.isArray);
  const get = (key: string) =>
    typeof params[key] === "string" ? params[key].trim() : "";
  const text = (key: string, max = 80) => {
    const value = get(key);
    if (value.length > max) invalid = true;
    return value.slice(0, max);
  };
  const choose = <T extends string>(
    key: string,
    values: readonly T[],
    fallback: T,
  ): T => {
    const value = get(key);
    if (!value) return fallback;
    if (!values.includes(value as T)) {
      invalid = true;
      return fallback;
    }
    return value as T;
  };
  const price = (key: string) => {
    const value = get(key);
    if (value && tiyn(value) === null) {
      invalid = true;
      return "";
    }
    return value;
  };
  const pageText = get("page");
  const page = pageText ? Number(pageText) : 1;
  if (pageText && (!/^\d+$/.test(pageText) || page < 1 || page > 10000))
    invalid = true;
  const minPrice = price("minPrice"),
    maxPrice = price("maxPrice");
  if (minPrice && maxPrice && tiyn(minPrice)! > tiyn(maxPrice)!) invalid = true;
  const filters = {
    q: text("q", 120),
    subject: text("subject"),
    category: text("category"),
    city: text("city"),
    level: text("level"),
    exam: text("exam"),
    language: text("language"),
    format: choose("format", ["", "ONLINE", "OFFLINE"] as const, ""),
    // "weekend" — суббота или воскресенье.
    weekday: choose(
      "weekday",
      ["", "1", "2", "3", "4", "5", "6", "7", "weekend"],
      "",
    ),
    time: choose("time", ["", "morning", "afternoon", "evening"] as const, ""),
    minPrice,
    maxPrice,
    seats: choose("seats", ["", "1"], "") === "1",
    trial: choose("trial", ["", "1"], "") === "1",
    sort: choose(
      "sort",
      ["latest", "price-asc", "price-desc", "start"] as const,
      "latest",
    ),
    page: Number.isInteger(page) && page >= 1 && page <= 10000 ? page : 1,
  };
  const keys = new Set([...Object.keys(filters), "page"]);
  if (Object.keys(params).some((key) => !keys.has(key))) invalid = true;
  return { ...filters, invalid };
}
export function filterUrl(filters: CatalogFilters, page = filters.page) {
  const query = new URLSearchParams();
  for (const key of [
    "q",
    "subject",
    "category",
    "city",
    "level",
    "exam",
    "language",
    "format",
    "weekday",
    "time",
    "minPrice",
    "maxPrice",
  ] as const)
    if (filters[key]) query.set(key, filters[key]);
  if (filters.seats) query.set("seats", "1");
  if (filters.trial) query.set("trial", "1");
  if (filters.sort !== "latest") query.set("sort", filters.sort);
  if (page > 1) query.set("page", String(page));
  return query.size ? `?${query}` : "";
}
export function hasFilters(filters: CatalogFilters) {
  return Boolean(filterUrl({ ...filters, page: 1 }) || filters.invalid);
}

// Аудит безопасности 4 декабря 2026 года: адрес клиента для лимитов частоты, заголовки
// и настройки прокси. Без базы данных.
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { clientIp } from "@/modules/auth/client-ip";
import nextConfig from "../next.config";

const header = "x-synyp-client-ip";
const withIp = (value: string, extra: Record<string, string> = {}) =>
  new Headers({ [header]: value, ...extra });

afterEach(() => {
  delete process.env.SYNYP_CLIENT_IP_HEADER;
});

describe("адрес клиента для лимитов", () => {
  it("без настройки прокси адреса нет: лимиты общие", () => {
    expect(clientIp(withIp("203.0.113.5"))).toBeNull();
  });
  it("читает только заголовок прокси, X-Forwarded-For клиента не учитывается", () => {
    process.env.SYNYP_CLIENT_IP_HEADER = header;
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5" }))).toBe(
      null,
    );
    expect(
      clientIp(withIp("203.0.113.5", { "x-forwarded-for": "198.51.100.1" })),
    ).toBe("203.0.113.5");
  });
  it("отклоняет не-адреса и сводит IPv6 к сети /64", () => {
    process.env.SYNYP_CLIENT_IP_HEADER = header;
    for (const bad of ["", "all", "203.0.113.5, 198.51.100.1", "fe80::1%eth0"])
      expect(clientIp(withIp(bad))).toBeNull();
    expect(clientIp(withIp("::ffff:203.0.113.5"))).toBe("203.0.113.5");
    expect(clientIp(withIp("2001:db8:a:b:1:2:3:4"))).toBe("2001:db8:a:b::/64");
    expect(clientIp(withIp("2001:DB8:a:b::9"))).toBe("2001:db8:a:b::/64");
    expect(clientIp(withIp("2001:db8::1"))).toBe("2001:db8:0:0::/64");
  });
});

describe("прокси и заголовки", () => {
  it("Caddy ставит адрес клиента сам, приложение его читает", () => {
    for (const file of ["ops/Caddyfile", "ops/Caddyfile.preview"]) {
      const text = readFileSync(file, "utf8");
      expect(text).toMatch(/header_up X-Synyp-Client-Ip \{client_ip\}/);
      expect(text).toMatch(
        /@internal path \/api\/internal \/api\/internal\/\*/,
      );
    }
    const compose = readFileSync("compose.production.yaml", "utf8");
    expect(compose).toContain("SYNYP_CLIENT_IP_HEADER: x-synyp-client-ip");
    // Приложение доступно только через Caddy: иначе заголовок можно подделать.
    const app = compose.split(/\n {2}app:\n/)[1]!.split(/\n {2}\S/)[0]!;
    expect(app).not.toMatch(/ports:/);
    // Наружу приложение выходит только через сеть mail: ops/firewall/egress.sh
    // оставляет в ней один почтовый сервер. Сеть web (интернет) — только у Caddy.
    expect(app).toContain("networks: [data, front, mail]");
    expect(compose).toContain("front: { internal: true }");
    expect(compose).toContain("com.docker.network.bridge.name: synyp-mail");
    expect(readFileSync("ops/firewall/egress.sh", "utf8")).toContain(
      "bridge=synyp-mail",
    );
  });
  it("общие заголовки безопасности на всех адресах", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((rule) => rule.source === "/:path*")!;
    const values = Object.fromEntries(
      all.headers.map((h) => [h.key.toLowerCase(), h.value]),
    );
    expect(values).toMatchObject({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "cross-origin-opener-policy": "same-origin",
    });
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

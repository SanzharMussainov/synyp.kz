import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    // `npm run test:coverage`: server code only. Pages and components are checked by E2E;
    // generated Prisma client and the Kazakh dictionaries (data) are left out.
    coverage: {
      provider: "v8",
      include: [
        "src/modules/**/*.ts",
        "src/lib/**/*.ts",
        "src/i18n/*.ts",
        "src/admin-tools/**/*.ts",
        "src/proxy.ts",
      ],
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
    },
  },
});

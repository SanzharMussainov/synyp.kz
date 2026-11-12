import { requireRuntimeRole } from "./runtime-role";
import { SerialPrismaPg } from "./serial-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalDb = globalThis as unknown as { prisma?: PrismaClient };
export const db =
  globalDb.prisma ??
  new PrismaClient({
    adapter: new SerialPrismaPg({
      connectionString: process.env.DATABASE_URL,
      onConnect: requireRuntimeRole,
    }),
    log: [],
  });
if (process.env.NODE_ENV !== "production") globalDb.prisma = db;

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

function crearCliente() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta la variable de entorno DATABASE_URL");
  // Pool chico: en serverless cada instancia abre sus propias conexiones.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: process.env.NODE_ENV === "production" ? 3 : 10 }) });
}

export const prisma: PrismaClient = globalThis.__prisma ?? crearCliente();
if (process.env.NODE_ENV !== "production") globalThis.__prisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

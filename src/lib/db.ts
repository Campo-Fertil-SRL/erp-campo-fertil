import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

function crearCliente() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta la variable de entorno DATABASE_URL");
  // Pool chico: en serverless (pruebas online) cada instancia abre sus propias conexiones; DB_POOL_MAX lo ajusta
  // sin tocar código (en un VPS con Docker se puede subir). La URL siempre viene de la variable de entorno.
  const max = Number(process.env.DB_POOL_MAX) || (process.env.NODE_ENV === "production" ? 3 : 10);
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max }) });
}

/** El cliente se crea recién en el primer uso (no al importar): así compilar sin base configurada no falla. */
function cliente(): PrismaClient {
  if (!globalThis.__prisma) globalThis.__prisma = crearCliente();
  return globalThis.__prisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_, prop) {
    const c = cliente();
    const v = Reflect.get(c, prop, c);
    return typeof v === "function" ? v.bind(c) : v;
  },
});

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

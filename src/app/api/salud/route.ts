import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { APP_VERSION, APP_ETAPA, entorno } from "@/lib/version";

export const dynamic = "force-dynamic";

/** Chequeo de salud: versión y conexión a la base (sin datos sensibles). */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, version: APP_VERSION, etapa: APP_ETAPA, entorno: entorno(), base: "ok" });
  } catch {
    return NextResponse.json({ ok: false, version: APP_VERSION, etapa: APP_ETAPA, entorno: entorno(), base: "error" }, { status: 503 });
  }
}

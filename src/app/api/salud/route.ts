import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { APP_VERSION, APP_ENV } from "@/lib/version";

export const dynamic = "force-dynamic";

/** Chequeo de salud: versión y conexión a la base (sin datos sensibles). */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, version: APP_VERSION, entorno: APP_ENV, base: "ok" });
  } catch {
    return NextResponse.json({ ok: false, version: APP_VERSION, entorno: APP_ENV, base: "error" }, { status: 503 });
  }
}

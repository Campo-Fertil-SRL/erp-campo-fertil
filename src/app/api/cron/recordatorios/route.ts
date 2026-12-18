import { NextResponse } from "next/server";
import { autorizadoCron, revisarRecordatorios } from "@/lib/cron";

export const dynamic = "force-dynamic";

/** FB-453: la llama Vercel Cron (ver vercel.json). Solo con el secreto CRON_SECRET. */
export async function GET(req: Request) {
  if (!autorizadoCron(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await revisarRecordatorios()) });
  } catch (e) {
    console.error("[ERP] Cron recordatorios:", e);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

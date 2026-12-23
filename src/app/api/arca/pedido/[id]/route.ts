import { promises as fs } from "node:fs";
import { NextResponse } from "next/server";
import { obtenerUsuario, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ambienteArca, archivos, soloDigitos } from "@/lib/arca/config";

/** FB-285: descarga el pedido de certificado (CSR) para subirlo en ARCA. La clave privada nunca se descarga. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await obtenerUsuario();
  if (!u) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!tienePermiso(u, "configuracion.configurar")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const r = await prisma.razonSocial.findUnique({ where: { id: Number((await params).id) } });
  const cuit = soloDigitos(r?.cuit);
  const csr = cuit ? await fs.readFile(archivos(cuit, new URL(req.url).searchParams.get("amb") === "homologacion" ? "homologacion" : ambienteArca()).pedido, "utf8").catch(() => null) : null;
  if (!csr) return NextResponse.json({ error: "Todavía no se generó el pedido" }, { status: 404 });
  return new NextResponse(csr, { headers: { "Content-Type": "application/pkcs10", "Content-Disposition": `attachment; filename="pedido-arca-${cuit}.csr"` } });
}

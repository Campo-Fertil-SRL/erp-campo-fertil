"use server";
// FB-285: certificado de ARCA por razón social (generar pedido, subir certificado, probar conexión).
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { auditar } from "@/lib/auditoria";
import { cuitValido, generarPedido, guardarCertificado, soloDigitos } from "@/lib/arca/config";
import { probarConexion } from "@/lib/arca/wscpe";

export type EstadoArca = { ok?: boolean; mensaje?: string } | undefined;

async function razon(id: number) {
  const r = await prisma.razonSocial.findUnique({ where: { id } });
  if (!r) throw new Error("La razón social no existe");
  if (!cuitValido(r.cuit ?? "")) throw new Error(`Cargale un CUIT válido a ${r.nombre} (Configuración → Razones sociales)`);
  return { ...r, cuit: soloDigitos(r.cuit) };
}

export async function accionArca(_p: EstadoArca, f: FormData): Promise<EstadoArca> {
  try {
    const u = await requerirPermiso("configuracion.configurar");
    const r = await razon(Number(f.get("razonSocialId")));
    const op = String(f.get("op"));
    let mensaje = "";
    if (op === "pedido") {
      await generarPedido(r.cuit, r.nombre);
      mensaje = "Pedido de certificado generado. Descargalo y subilo en ARCA (paso 2).";
    } else if (op === "certificado") {
      const a = f.get("archivo");
      if (!(a instanceof File) || !a.size) throw new Error("Elegí el archivo .crt que te dio ARCA");
      if (a.size > 20000) throw new Error("El archivo es demasiado grande para ser un certificado");
      await guardarCertificado(r.cuit, await a.text());
      mensaje = "Certificado cargado. Ahora tocá «Probar conexión».";
    } else if (op === "sucursal") {
      // FB-465: el número de sucursal con el que emite las cartas de porte (1 a 99999)
      const n = Number(String(f.get("sucursalCpe") ?? "").trim());
      if (!Number.isInteger(n) || n < 1 || n > 99999) throw new Error("La sucursal es un número de 1 a 99999");
      await prisma.razonSocial.update({ where: { id: r.id }, data: { sucursalCpe: n } });
      mensaje = `Las cartas de porte de ${r.nombre} se emiten con la sucursal ${n}.`;
    } else if (op === "probar") {
      const x = await probarConexion(r.cuit);
      mensaje = `Conexión con ARCA correcta (${x.granos} tipos de grano recibidos). Ya podés traer, emitir y confirmar cartas de porte.`;
    } else throw new Error("Operación desconocida");
    await auditar({ usuarioId: u.id, operacion: `ARCA_${op.toUpperCase()}`, modulo: "configuracion", despues: { razonSocial: r.nombre, cuit: r.cuit } });
    revalidatePath("/configuracion/arca");
    return { ok: true, mensaje };
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
}

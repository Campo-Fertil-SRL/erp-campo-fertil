"use server";
import { errorCuentasFormulario } from "@/lib/finanzas/accesoCuentas";
import { pesos } from "@/lib/formato";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { crearLiquidacion, pendientes, sueldoDelPeriodo, agregarItemManual, quitarItem, cambiarEstadoLiquidacion, actualizarMontos, crearAdelanto, anularAdelanto } from "@/lib/liquidaciones";
import { numeroViaje, toneladasDescarga } from "@/lib/viajes/calculos";
import { parsearNumero } from "@/lib/validaciones";

const fechaDe = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const volver = (id: number, msg: string) => redirect(`/liquidaciones/${id}?ok=${encodeURIComponent(msg)}`);

export async function vistaPreviaLiquidacion(choferId: string, desde: string, hasta: string) {
  await requerirPermiso("liquidaciones.crear");
  const d1 = fechaDe(desde), d2 = fechaDe(hasta);
  if (!choferId || !d1 || !d2) return null;
  const p = await pendientes(prisma, Number(choferId), d1, d2);
  const chofer = await prisma.chofer.findUnique({ where: { id: Number(choferId) } });
  return {
    sueldo: chofer ? sueldoDelPeriodo(chofer, d1, d2)?.importe ?? null : null,
    viajes: p.viajes.map((v) => ({ id: v.id, numero: numeroViaje(v.numero), fecha: v.fecha.toISOString().slice(0, 10), recorrido: `${v.origen.nombre} → ${v.destino.nombre}`, toneladas: v.toneladas?.toString() ?? "0", ctg: v.cartaPorte ?? "", descarga: toneladasDescarga(v), importe: v.importe.toString(), comision: v.comisionImporte.toString(), viaticos: v.gastos.reduce((a, g) => a + Number(g.importe), 0) })),
    adelantos: p.adelantos.map((a) => ({ id: a.id, fecha: a.fecha.toISOString().slice(0, 10), concepto: a.concepto, importe: a.importe.toString() })),
  };
}

export async function crearLiquidacionAccion(_p: { error?: string } | undefined, f: FormData) {
  const u = await requerirPermiso("liquidaciones.crear");
  const d1 = fechaDe(String(f.get("desde"))), d2 = fechaDe(String(f.get("hasta")));
  if (!f.get("choferId") || !d1 || !d2) return { error: "Elegí chofer y período" };
  let id: number;
  try {
    id = await crearLiquidacion({ choferId: Number(f.get("choferId")), desde: d1, hasta: d2, observaciones: String(f.get("observaciones") ?? "").trim() || null }, u.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/liquidaciones");
  redirect(`/liquidaciones/${id}?ok=${encodeURIComponent("Liquidación creada en Borrador.")}`);
}

export async function itemManualAccion(id: number, f: FormData) {
  const u = await requerirPermiso("liquidaciones.editar");
  const imp = parsearNumero(String(f.get("importe") ?? ""));
  let msg = "Renglón agregado.";
  try {
    if (!imp || imp === "NaN") throw new Error("Importe inválido");
    await agregarItemManual(id, { tipo: String(f.get("tipo")) as "ADICIONAL" | "DESCUENTO", descripcion: String(f.get("descripcion") ?? ""), importe: imp }, u.id);
  } catch (e) {
    msg = `Error: ${(e as Error).message}`;
  }
  volver(id, msg);
}

export async function quitarItemAccion(id: number, itemId: number) {
  const u = await requerirPermiso("liquidaciones.editar");
  let msg = "Renglón quitado.";
  try { await quitarItem(id, itemId, u.id); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  volver(id, msg);
}

export async function actualizarAccion(id: number) {
  const u = await requerirPermiso("liquidaciones.editar");
  let msg = "";
  try {
    const r = await actualizarMontos(id, u.id);
    const partes = [r.agregados ? `se agregaron ${r.agregados} renglón(es) pendientes` : "", r.viajesCambiados ? `se recalcularon ${r.viajesCambiados} viaje(s) con el % de comisión actual del chofer` : ""].filter(Boolean);
    msg = partes.length || !r.antes.eq(r.despues) ? `Montos actualizados: ${partes.join(" y ") || "se actualizó el sueldo fijo"}. Total: ${pesos(r.antes)} → ${pesos(r.despues)}.` : "Ya estaba actualizada: no hay cambios.";
  } catch (e) { msg = `Error: ${(e as Error).message}`; }
  volver(id, msg);
}

// Revisar y aprobar son permisos distintos (FB-040): unos usuarios revisan y otros aprueban.
// Volver a borrador (rechazar una revisada) lo puede hacer quien revisa o quien aprueba.
const PERMISO_ESTADO: Record<string, string | string[]> = { REVISADA: "liquidaciones.revisar", BORRADOR: ["liquidaciones.revisar", "liquidaciones.aprobar"], APROBADA: "liquidaciones.aprobar", PAGADA: "liquidaciones.liquidar", ANULADA: "liquidaciones.anular" };

export async function estadoAccion(id: number, f: FormData) {
  const nuevo = String(f.get("estado"));
  const u = await requerirPermiso(PERMISO_ESTADO[nuevo] ?? "liquidaciones.editar");
  let msg = "Estado actualizado.";
  try {
    const errCuenta = await errorCuentasFormulario(u, f); // FB-319
    if (errCuenta) throw new Error(errCuenta);
    await cambiarEstadoLiquidacion(id, nuevo, u.id, { observacion: String(f.get("observacion") ?? "") || null, fechaPago: fechaDe(String(f.get("fechaPago") ?? "")), medioPago: String(f.get("medioPago") ?? "") || null, cuentaId: Number(f.get("cuentaId")) || null });
  } catch (e) {
    msg = `Error: ${(e as Error).message}`;
  }
  revalidatePath("/liquidaciones");
  volver(id, msg);
}

export async function crearAdelantoAccion(_p: { mensaje?: string; ok?: boolean } | undefined, f: FormData) {
  const u = await requerirPermiso("adelantos.crear");
  const imp = parsearNumero(String(f.get("importe") ?? ""));
  const fecha = fechaDe(String(f.get("fecha")));
  try {
    if (!f.get("choferId")) throw new Error("Elegí el chofer");
    if (!imp || imp === "NaN") throw new Error("Importe inválido");
    if (!fecha) throw new Error("Fecha inválida");
    await crearAdelanto({ choferId: Number(f.get("choferId")), fecha, importe: imp, concepto: String(f.get("concepto") ?? ""), medio: String(f.get("medio") ?? "") || null }, u.id);
  } catch (e) {
    return { mensaje: (e as Error).message };
  }
  revalidatePath("/adelantos");
  return { ok: true, mensaje: "Adelanto registrado: queda en la cuenta corriente del chofer y se descuenta al pagarle." };
}

export async function anularAdelantoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("adelantos.anular");
  let msg = "Adelanto anulado: ya no se descuenta en la cuenta corriente.";
  try { await anularAdelanto(id, u.id, String(f.get("motivo") ?? "")); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/adelantos");
  revalidatePath("/cuenta-corriente-choferes");
  // Vuelve a donde se anuló: la cuenta corriente del chofer (FB-104) o el listado de adelantos
  const volver = String(f.get("volver") ?? "");
  redirect(volver.startsWith("/cuenta-corriente-choferes") ? `${volver}&ok=${encodeURIComponent(msg)}` : `/adelantos?ok=${encodeURIComponent(msg)}`);
}

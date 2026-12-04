"use server";
import { errorCuentasFormulario } from "@/lib/finanzas/accesoCuentas";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { parsearNumero } from "@/lib/validaciones";
import { anularAjuste, anularPagoChofer, cambiarImputacionAjuste, clasificarAjustes, crearAjuste, crearPagoChofer, pendienteDeLiquidar } from "@/lib/choferes/cuentaCorriente";
import { crearAdelanto, crearLiquidacion } from "@/lib/liquidaciones";

const fechaDe = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);
const volver = (choferId: number, msg: string, accion?: string, ver?: string) => redirect(`/cuenta-corriente-choferes?chofer=${choferId}${accion ? `&accion=${accion}` : ""}${ver && /^[aj]\d+$/.test(ver) ? `&ver=${ver}` : ""}&ok=${encodeURIComponent(msg)}`);
const ids = (f: FormData, k: string) => f.getAll(k).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);

export async function ajusteAccion(choferId: number, f: FormData) {
  const u = await requerirPermiso("cuenta_corriente_choferes.crear");
  let msg = "Ajuste registrado.";
  try {
    const fecha = fechaDe(String(f.get("fecha") ?? ""));
    const imp = parsearNumero(String(f.get("importe") ?? ""));
    if (!fecha) throw new Error("Fecha inválida");
    if (!imp || imp === "NaN") throw new Error("Importe inválido");
    const imputacion = String(f.get("imputacion") ?? "");
    if (!imputacion) throw new Error("Elegí a qué va el ajuste en el estado de resultados");
    await crearAjuste({ choferId, fecha, tipo: String(f.get("tipo") ?? ""), concepto: String(f.get("concepto") ?? ""), importe: imp, imputacion }, u.id);
  } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/cuenta-corriente-choferes");
  volver(choferId, msg, "ajuste");
}

/** A qué va un ajuste en el estado de resultados de camiones (FB-102). */
export async function imputacionAjusteAccion(choferId: number, ajusteId: number, f: FormData) {
  const u = await requerirPermiso("cuenta_corriente_choferes.crear");
  let msg = "Ajuste clasificado.";
  try { await cambiarImputacionAjuste(ajusteId, String(f.get("imputacion") ?? "") || null, u.id); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/cuenta-corriente-choferes");
  revalidatePath("/rentabilidad-flota");
  volver(choferId, msg, f.get("ver") ? undefined : "ajuste", String(f.get("ver") ?? ""));
}

export async function anularAjusteAccion(choferId: number, ajusteId: number, f: FormData) {
  const u = await requerirPermiso("cuenta_corriente_choferes.anular");
  let msg = "Ajuste anulado.";
  try { await anularAjuste(ajusteId, String(f.get("motivo") ?? ""), u.id); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/cuenta-corriente-choferes");
  volver(choferId, msg, f.get("ver") ? undefined : "ajuste", String(f.get("ver") ?? ""));
}

export async function pagarAccion(choferId: number, f: FormData) {
  const u = await requerirPermiso("pagos_choferes.crear");
  let id = 0;
  try {
    const fecha = fechaDe(String(f.get("fecha") ?? ""));
    if (!fecha) throw new Error("Fecha inválida");
    const errCuenta = await errorCuentasFormulario(u, f); // FB-319
    if (errCuenta) throw new Error(errCuenta);
    id = await crearPagoChofer({
      choferId, fecha, medio: String(f.get("medio") ?? ""), cuentaId: Number(f.get("cuentaId")) || null, observaciones: String(f.get("observaciones") ?? ""),
      montoPagado: String(f.get("montoPagado") ?? "") || null,
      // Uno o varios medios (FB-111): una fila por medio, en el mismo orden
      medios: f.getAll("medMedio").map((m, i) => ({ medio: String(m), importe: String(f.getAll("medImporte")[i] ?? ""), cuentaId: Number(f.getAll("medCuenta")[i]) || null, referencia: String(f.getAll("medRef")[i] ?? "") })),
      liquidacionIds: ids(f, "liquidacion"), ajusteIds: ids(f, "ajuste"), adelantoIds: ids(f, "adelanto"),
    }, u.id);
  } catch (e) { volver(choferId, `Error: ${(e as Error).message}`, "pago"); }
  revalidatePath("/cuenta-corriente-choferes");
  revalidatePath("/pagos-choferes");
  redirect(`/pagos-choferes/${id}?ok=${encodeURIComponent("Orden de pago registrada.")}`);
}

export async function anularPagoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("pagos_choferes.anular");
  let msg = "Orden de pago anulada: lo pagado vuelve a quedar pendiente en la cuenta corriente.";
  try { await anularPagoChofer(id, String(f.get("motivo") ?? ""), u.id); } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/pagos-choferes");
  redirect(`/pagos-choferes/${id}?ok=${encodeURIComponent(msg)}`);
}

/** «Hacer la liquidación» desde la cuenta corriente: todos los viajes finalizados sin liquidar, hasta hoy (FB-034). */
export async function liquidarAccion(choferId: number) {
  const u = await requerirPermiso("liquidaciones.crear");
  let id = 0;
  try {
    const p = await pendienteDeLiquidar(choferId);
    const hoy = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const desde = p.desde ?? new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1));
    id = await crearLiquidacion({ choferId, desde, hasta: hoy }, u.id);
  } catch (e) { volver(choferId, `Error: ${(e as Error).message}`, "liquidacion"); }
  revalidatePath("/cuenta-corriente-choferes");
  redirect(`/liquidaciones/${id}?ok=${encodeURIComponent("Liquidación creada en Borrador: revisala y marcala como revisada; después la aprueba quien tenga ese permiso y queda lista para pagar.")}`);
}

/** Adelanto cargado desde la cuenta corriente del chofer (FB-034). */
export async function adelantoAccion(choferId: number, f: FormData) {
  const u = await requerirPermiso("adelantos.crear");
  let msg = "Adelanto registrado.";
  try {
    const fecha = fechaDe(String(f.get("fecha") ?? ""));
    const imp = parsearNumero(String(f.get("importe") ?? ""));
    if (!fecha) throw new Error("Fecha inválida");
    if (!imp || imp === "NaN") throw new Error("Importe inválido");
    await crearAdelanto({ choferId, fecha, importe: imp, concepto: String(f.get("concepto") ?? ""), medio: String(f.get("medio") ?? "") || null }, u.id);
  } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/cuenta-corriente-choferes");
  volver(choferId, msg, "adelanto");
}

/** Clasificación de ajustes (FB-115/119), desde la pantalla Ajustes: de a uno o de a muchos; vuelve a donde estaba. */
export async function clasificarAjustesAccion(f: FormData) {
  const u = await requerirPermiso("cuenta_corriente_choferes.crear");
  const volverA = String(f.get("volver") ?? "");
  let msg: string;
  try {
    const ids = f.get("todos") ? String(f.get("todos")).split(",").map(Number) : ids_(f);
    const n = await clasificarAjustes(ids, String(f.get("imputacion") ?? ""), u.id);
    msg = n === 1 ? "1 ajuste clasificado." : `${n} ajustes clasificados.`;
  } catch (e) { msg = `Error: ${(e as Error).message}`; }
  revalidatePath("/cuenta-corriente-choferes");
  revalidatePath("/rentabilidad-flota");
  const destino = volverA.startsWith("/cuenta-corriente-choferes") || volverA.startsWith("/ajustes-choferes") ? volverA.replace(/[?&]ok=[^&]*/, "") : "/ajustes-choferes";
  redirect(`${destino}${destino.includes("?") ? "&" : "?"}ok=${encodeURIComponent(msg)}`);
}
const ids_ = (f: FormData) => ids(f, "id");

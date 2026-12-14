"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { revalorizarCosechas } from "@/lib/planta/contratos";
import { requerirPermiso } from "@/lib/auth";
import { anularIngreso, cerrarIngresos, completarMermas, sincronizarCosechas, guardarIngreso, type EntradaIngreso, cambiarPreciosServicios } from "@/lib/planta/servicio";
import { prisma } from "@/lib/db";
import { auditar } from "@/lib/auditoria";
import { parsearNumero } from "@/lib/validaciones";
import { ESTADOS_SERVICIO, SERVICIOS } from "@/lib/planta/calculos";

import { completarServiciosComprador, guardarPrecioComprador } from "@/lib/planta/serviciosComprador";

/** FB-424: alta / cambio / baja de un precio de la lista de servicios de un comprador. */
export async function guardarPrecioCompradorAccion(f: FormData) {
  const u = await requerirPermiso("planta.configurar");
  const g = (k: string) => String(f.get(k) ?? "").trim();
  const id = Number(g("id")) || undefined;
  const r = await guardarPrecioComprador({ id, compradorId: g("compradorId"), productoId: g("productoId"), concepto: g("concepto"), calculo: g("calculo"), precio: g("precio"), moneda: g("moneda"), humedadDesde: g("humedadDesde"), porFraccion: f.get("porFraccion") === "1", activo: g("quitar") !== "1" }, u.id);
  revalidatePath("/planta/precios");
  redirect(`/planta/precios?comprador=${g("compradorId")}&${r.ok ? `ok=${encodeURIComponent(g("quitar") === "1" ? "Precio quitado" : "Precio guardado")}` : `error=${encodeURIComponent(r.error)}`}#comprador`);
}

/** FB-424: calcula los servicios de los egresos de un comprador que no tienen ninguno cargado. */
export async function completarServiciosCompradorAccion(compradorId: number) {
  const u = await requerirPermiso("planta.editar");
  const r = await completarServiciosComprador(compradorId, u.id);
  revalidatePath("/planta/egresos");
  redirect(`/planta/precios?comprador=${compradorId}&ok=${encodeURIComponent(`Servicios calculados en ${r.hechos} egreso(s) de ${r.revisados} sin servicios`)}#comprador`);
}

export type EstadoIngreso = { errores?: Record<string, string>; mensaje?: string; valores?: Record<string, string> } | undefined;

export async function guardarIngresoAccion(id: number | null, _p: EstadoIngreso, f: FormData): Promise<EstadoIngreso> {
  const valores = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)])) as Record<string, string>;
  let nuevoId: number;
  try {
    const u = await requerirPermiso(id ? "planta.editar" : "planta.crear");
    const r = await guardarIngreso(valores as unknown as EntradaIngreso, id, u.id);
    if (!r.ok) return { errores: r.errores, mensaje: r.errores._ ?? "Revisá los campos marcados", valores };
    nuevoId = r.id;
  } catch (e) { return { mensaje: (e as Error).message, valores }; }
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta");
  redirect(`/planta/${nuevoId}?ok=${id ? "editado" : "creado"}`);
}

export async function anularIngresoAccion(id: number, f: FormData) {
  const u = await requerirPermiso("planta.anular");
  const r = await anularIngreso(id, String(f.get("motivo") ?? ""), u.id);
  if (!r.ok) redirect(`/planta/${id}?error=${encodeURIComponent(r.error)}`);
  await revalorizarCosechas(); // FB-232
  revalidatePath("/planta");
  redirect(`/planta/${id}?ok=anulado`);
}

/** Cambia el estado de los servicios de varios ingresos (FB-160): facturado (con N° de factura), cobrado, descontado. */
export async function estadoServiciosAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const ids = f.getAll("ingreso").map(Number).filter(Boolean);
  const estado = String(f.get("estado") ?? "");
  const factura = String(f.get("numeroFactura") ?? "").trim().slice(0, 40) || null;
  const volver = String(f.get("volver") ?? "/planta/servicios");
  if (!ids.length || !ESTADOS_SERVICIO.some(([k]) => k === estado)) redirect(`${volver}${volver.includes("?") ? "&" : "?"}error=${encodeURIComponent("Tildá los ingresos y elegí el estado")}`);
  // FB-163: el precio de cada cliente se ajusta acá, al facturar (vacío = queda el que tenía cada ingreso)
  const precios = Object.fromEntries(["precioParitaria", "precioSecado", "precioFumigacion", "precioInhibidor", "tipoCambio"].map((k) => [k, String(f.get(k) ?? "")]));
  const rp = await cambiarPreciosServicios(ids, precios, u.id);
  if (!rp.ok) redirect(`${volver}${volver.includes("?") ? "&" : "?"}error=${encodeURIComponent(rp.mensaje)}`);
  const antes = await prisma.ingresoPlanta.findMany({ where: { id: { in: ids }, anulado: false, estadoServicios: { not: "INTERNO" } } });
  await prisma.$transaction(async (tx) => {
    for (const i of antes) {
      await tx.ingresoPlanta.update({ where: { id: i.id }, data: { estadoServicios: estado, ...(factura ? { numeroFactura: factura } : {}) } });
      await auditar({ usuarioId: u.id, operacion: "EDITAR", modulo: "planta", registroId: i.id, antes: { estadoServicios: i.estadoServicios, numeroFactura: i.numeroFactura }, despues: { estadoServicios: estado, numeroFactura: factura ?? i.numeroFactura } }, tx);
    }
  });
  revalidatePath("/planta/servicios");
  redirect(`${volver}${volver.includes("?") ? "&" : "?"}ok=${encodeURIComponent(`${antes.length} ingreso(s) pasaron a ${ESTADOS_SERVICIO.find(([k]) => k === estado)?.[1]}${rp.cambiados ? " con los precios indicados" : ""}`)}`);
}

/** Precio de un servicio (general o de un cliente), en U$D por tonelada (FB-160). Vacío = se borra el precio del cliente. */
export async function guardarPrecioAccion(f: FormData) {
  // FB-173: cada precio rige «desde» una fecha (historial); para todos los clientes o para Campo Fértil.
  // Con el mismo servicio, destinatario y fecha se corrige; con el precio vacío se borra ese renglón del historial.
  const u = await requerirPermiso("planta.configurar");
  const servicio = String(f.get("servicio") ?? "");
  const clienteId = Number(f.get("clienteId")) || null;
  const desdeTxt = String(f.get("desde") ?? "");
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(desdeTxt) ? new Date(`${desdeTxt}T00:00:00Z`) : null;
  const p = parsearNumero(String(f.get("precio") ?? ""));
  if (!SERVICIOS.some(([k]) => k === servicio) || !desde || p === "NaN" || (p !== null && Number(p) < 0)) redirect(`/planta/precios?error=${encodeURIComponent("Revisá el servicio, la fecha y el precio")}`);
  if (clienteId && !(await prisma.cliente.findFirst({ where: { id: clienteId, interno: true } }))) redirect(`/planta/precios?error=${encodeURIComponent("Solo se carga aparte el precio de Campo Fértil")}`);
  const actual = await prisma.precioServicioPlanta.findFirst({ where: { servicio, clienteId, desde: desde! } });
  if (p === null) { if (actual) await prisma.precioServicioPlanta.delete({ where: { id: actual.id } }); }
  else if (actual) await prisma.precioServicioPlanta.update({ where: { id: actual.id }, data: { precioUsd: p, usuarioId: u.id } });
  else await prisma.precioServicioPlanta.create({ data: { servicio, clienteId, desde: desde!, precioUsd: p, usuarioId: u.id } });
  await auditar({ usuarioId: u.id, operacion: p === null ? "ANULAR" : actual ? "EDITAR" : "CREAR", modulo: "planta", registroId: actual?.id, antes: actual, despues: { servicio, clienteId, desde: desdeTxt, precioUsd: p } });
  revalidatePath("/planta/precios");
  redirect("/planta/precios?ok=1");
}

/** FB-193: completa la merma por humedad de los ingresos ya cargados que la tienen en 0. */
export async function completarMermasAccion() {
  const u = await requerirPermiso("planta.editar");
  const r = await completarMermas(u.id, true);
  revalidatePath("/planta");
  revalidatePath("/planta/stock");
  redirect(`/planta?mermas=${r.cantidad}`);
}

/** FB-203: trae a Cosechas los ingresos a planta propios que todavía no tienen su cosecha. */
export async function traerCosechasAccion() {
  await requerirPermiso("cosechas.editar");
  const r = await sincronizarCosechas();
  await revalorizarCosechas(); // FB-232
  revalidatePath("/cosechas");
  const msg = `Cosechas desde ingresos a planta: ${r.con}.${r.faltan.length ? ` Sin cosecha (${r.faltan.length}): ${r.faltan.join(" · ")}` : ""}`;
  redirect(`/cosechas?ok=${encodeURIComponent(msg)}`);
}

/** FB-230: cierra o reabre un ingreso desde su ficha. */
export async function cerrarIngresoAccion(id: number, cerrar: boolean) {
  const u = await requerirPermiso("planta.editar");
  await cerrarIngresos([id], cerrar, u.id);
  revalidatePath("/planta");
  redirect(`/planta/${id}?ok=${cerrar ? "cerrado" : "reabierto"}`);
}

/** FB-230: cierra o reabre los ingresos tildados en la lista. */
export async function cerrarIngresosAccion(f: FormData) {
  const u = await requerirPermiso("planta.editar");
  const cerrar = String(f.get("accion") ?? "cerrar") === "cerrar";
  const n = await cerrarIngresos(f.getAll("ingreso").map(Number), cerrar, u.id);
  const volver = String(f.get("volver") ?? "/planta");
  const destino = volver.startsWith("/planta") ? volver.replace(/[?&]ok=[^&]*/, "") : "/planta";
  revalidatePath("/planta");
  redirect(`${destino}${destino.includes("?") ? "&" : "?"}cerrados=${encodeURIComponent(`${n} ingreso(s) ${cerrar ? "cerrado(s)" : "reabierto(s)"}.`)}`);
}

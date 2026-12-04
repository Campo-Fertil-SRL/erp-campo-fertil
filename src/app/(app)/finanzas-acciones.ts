"use server";
// Acciones de servidor de Finanzas (facturación, cobranzas, proveedores, pagos, caja y bancos).
// La autorización se valida acá, por permiso, antes de llamar a cada servicio.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requerirPermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { numeroViaje } from "@/lib/viajes/calculos";
import { numeroOrden } from "@/lib/compras/calculos";
import { letraSegunCondicion, nombreComprobante } from "@/lib/finanzas/calculos";
import { emitirComprobanteCliente, anularComprobanteCliente, registrarCobranza, anularCobranza, imputarCobranza, pendientesVenta, viajesFacturables, descripcionViaje, detalleViajeFactura } from "@/lib/finanzas/ventas";
import { registrarComprobanteProveedor, anularComprobanteProveedor, registrarPago, anularPago, imputarPago, pendientesCompra } from "@/lib/finanzas/proveedores";
import { viajePorCtg } from "@/lib/viajes/porCtg";
import { transferirEntreCuentas, registrarMovimientoDirecto, anularMovimiento, egresoCajaImputado, asociarAdelantosCaja } from "@/lib/finanzas/tesoreria";
import type { ImputacionEntrada, MedioEntrada } from "@/lib/finanzas/comun";
import { errorCuentasFormulario, puedeVerCuenta } from "@/lib/finanzas/accesoCuentas";

export type EstadoFin = { errores?: Record<string, string>; mensaje?: string; ok?: boolean } | undefined;

const g = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const todos = (f: FormData, k: string) => f.getAll(k).map((v) => String(v).trim());
const fecha = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);

function leerMedios(f: FormData): MedioEntrada[] {
  const m = todos(f, "medMedio"), imp = todos(f, "medImporte"), cta = todos(f, "medCuenta"), ref = todos(f, "medReferencia"), fd = todos(f, "medFecha");
  return m.map((medio, i) => ({ medio, importe: imp[i] ?? "", cuentaId: cta[i] ?? "", referencia: ref[i] ?? "", fechaDiferida: fd[i] ?? "" }));
}
function leerImputaciones(f: FormData): ImputacionEntrada[] {
  const c = todos(f, "impComprobante"), imp = todos(f, "impImporte");
  return c.map((comprobanteId, i) => ({ comprobanteId, importe: imp[i] ?? "" })).filter((x) => x.importe);
}
async function intentar<T>(permiso: string | string[], fn: (usuarioId: number) => Promise<T>, f?: FormData): Promise<T | EstadoFin> {
  let u;
  try { u = await requerirPermiso(permiso); } catch (e) { return { mensaje: (e as Error).message }; }
  // FB-319: las cajas y bancos del formulario tienen que estar habilitados para el usuario
  if (f) { const err = await errorCuentasFormulario(u, f); if (err) return { mensaje: err }; }
  return fn(u.id);
}
/** Normaliza el resultado de anular/imputar: error del servicio, falta de permiso o éxito. */
function simple(r: unknown, exito: string): EstadoFin {
  const x = r as { error?: string; errores?: Record<string, string>; mensaje?: string; ok?: boolean } | undefined;
  if (x?.error) return { mensaje: x.error };
  if (x?.errores) return { errores: x.errores, mensaje: Object.values(x.errores)[0] };
  if (x?.ok) return { ok: true, mensaje: exito };
  return { mensaje: x?.mensaje ?? "No se pudo completar la operación" };
}
const pendienteJson = (p: { comprobante: { id: number; tipo: string; letra: string; puntoVenta: number; numero: number; fecha: Date; vencimiento: Date | null; total: { toString(): string } }; pendiente: { toString(): string } }) => ({
  id: p.comprobante.id, nombre: nombreComprobante(p.comprobante), fecha: fecha(p.comprobante.fecha)!, vencimiento: fecha(p.comprobante.vencimiento), total: p.comprobante.total.toString(), pendiente: p.pendiente.toString(), tipo: p.comprobante.tipo,
});

// ───── Ventas ─────

/** Datos del cliente para el formulario de comprobante / cobranza: viajes sin facturar, comprobantes pendientes y letra sugerida. */
export async function datosClienteAccion(clienteId: number) {
  await requerirPermiso(["facturacion.crear", "cobranzas.crear"]);
  const [cliente, viajes, pend] = await Promise.all([prisma.cliente.findUnique({ where: { id: clienteId } }), viajesFacturables(clienteId), pendientesVenta({ clienteId })]);
  return {
    letra: letraSegunCondicion(cliente?.condicionFiscal),
    viajes: viajes.map((v) => ({ id: v.id, numero: numeroViaje(v.numero), descripcion: descripcionViaje(v), fecha: fecha(v.fecha)!, ...detalleViajeFactura(v) })),
    pendientes: pend.filter((p) => p.pendiente.gt(0)).map(pendienteJson),
  };
}

export async function emitirComprobanteAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("facturacion.crear", (uid) => emitirComprobanteCliente({
    tipo: g(f, "tipo"), letra: g(f, "letra"), puntoVenta: g(f, "puntoVenta"), numero: g(f, "numero"), fecha: g(f, "fecha"), vencimiento: g(f, "vencimiento"), clienteId: g(f, "clienteId"),
    concepto: g(f, "concepto"), otrosImpuestos: g(f, "otrosImpuestos"), comprobanteAsociadoId: g(f, "comprobanteAsociadoId"), viajeIds: todos(f, "viajeId"), alicuotaViajes: g(f, "alicuotaViajes"),
    lineas: todos(f, "linDescripcion").map((descripcion, i) => ({ descripcion, cantidad: todos(f, "linCantidad")[i] ?? "", precioUnitario: todos(f, "linPrecio")[i] ?? "", alicuotaIva: todos(f, "linIva")[i] ?? "21" })),
  }, uid));
  if (!r || !("ok" in r) || !r.ok) return r && "errores" in r && r.errores ? { errores: r.errores, mensaje: Object.values(r.errores)[0] } : (r as EstadoFin);
  revalidatePath("/facturas");
  redirect(`/facturas/${(r as { id: number }).id}?ok=1`);
}

export async function anularComprobanteClienteAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("facturacion.anular", (uid) => anularComprobanteCliente(id, g(f, "motivo"), uid));
  revalidatePath(`/facturas/${id}`);
  return simple(r, "Comprobante anulado.");
}

export async function registrarCobranzaAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("cobranzas.crear", (uid) => registrarCobranza({ fecha: g(f, "fecha"), clienteId: g(f, "clienteId"), observaciones: g(f, "observaciones"), medios: leerMedios(f), imputaciones: leerImputaciones(f) }, uid), f);
  if (!r || !("ok" in r) || !r.ok) return r && "errores" in r && r.errores ? { errores: r.errores, mensaje: Object.values(r.errores)[0] } : (r as EstadoFin);
  revalidatePath("/cobranzas");
  redirect(`/cobranzas/${(r as { id: number }).id}?ok=1`);
}

export async function anularCobranzaAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("cobranzas.anular", (uid) => anularCobranza(id, g(f, "motivo"), uid));
  revalidatePath(`/cobranzas/${id}`);
  return simple(r, "Cobranza anulada.");
}

export async function imputarCobranzaAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("cobranzas.crear", (uid) => imputarCobranza(id, leerImputaciones(f), uid));
  revalidatePath(`/cobranzas/${id}`);
  return simple(r, "Imputación registrada.");
}

// ───── Proveedores ─────

export async function datosProveedorAccion(proveedorId: number) {
  await requerirPermiso(["comprobantes_proveedores.crear", "pagos.crear"]);
  const [ordenes, pend] = await Promise.all([
    prisma.ordenCompra.findMany({ where: { proveedorId, estado: { in: ["APROBADA", "EMITIDA", "PARCIAL", "RECIBIDA"] } }, orderBy: { numero: "desc" }, take: 50 }),
    pendientesCompra({ proveedorId }),
  ]);
  return {
    ordenes: ordenes.map((o) => ({ id: o.id, nombre: `${numeroOrden(o.numero)} · ${fecha(o.fecha)} · neto ${o.subtotal.toString()}`, neto: o.subtotal.toString(), iva: o.iva.toString(), centroCosto: o.centroCosto ?? "" })),
    pendientes: pend.filter((p) => p.pendiente.gt(0)).map(pendienteJson),
  };
}

export async function registrarComprobanteProveedorAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const campos = ["tipo", "letra", "puntoVenta", "numero", "fecha", "vencimiento", "proveedorId", "ordenCompraId", "concepto", "centroCosto", "neto", "iva", "otrosImpuestos", "comprobanteAsociadoId", "esGasto"] as const;
  const r = await intentar("comprobantes_proveedores.crear", (uid) => registrarComprobanteProveedor(Object.fromEntries(campos.map((c) => [c, g(f, c)])) as never, uid));
  if (!r || !("ok" in r) || !r.ok) return r && "errores" in r && r.errores ? { errores: r.errores, mensaje: Object.values(r.errores)[0] } : (r as EstadoFin);
  revalidatePath("/facturas-proveedores");
  const ok = r as { id: number; advertencia?: string };
  redirect(`/facturas-proveedores/${ok.id}?ok=1${ok.advertencia ? `&aviso=${encodeURIComponent(ok.advertencia)}` : ""}`);
}

export async function anularComprobanteProveedorAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("comprobantes_proveedores.anular", (uid) => anularComprobanteProveedor(id, g(f, "motivo"), uid));
  revalidatePath(`/facturas-proveedores/${id}`);
  return simple(r, "Comprobante anulado.");
}

export async function registrarPagoAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("pagos.crear", (uid) => registrarPago({ fecha: g(f, "fecha"), proveedorId: g(f, "proveedorId"), observaciones: g(f, "observaciones"), medios: leerMedios(f), imputaciones: leerImputaciones(f) }, uid), f);
  if (!r || !("ok" in r) || !r.ok) return r && "errores" in r && r.errores ? { errores: r.errores, mensaje: Object.values(r.errores)[0] } : (r as EstadoFin);
  revalidatePath("/pagos");
  redirect(`/pagos/${(r as { id: number }).id}?ok=1`);
}

export async function anularPagoAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("pagos.anular", (uid) => anularPago(id, g(f, "motivo"), uid));
  revalidatePath(`/pagos/${id}`);
  return simple(r, "Pago anulado.");
}

export async function imputarPagoAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("pagos.crear", (uid) => imputarPago(id, leerImputaciones(f), uid));
  revalidatePath(`/pagos/${id}`);
  return simple(r, "Imputación registrada.");
}

// ───── Caja y bancos ─────

export async function transferenciaTesoreriaAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("tesoreria.crear", (uid) => transferirEntreCuentas({ fecha: g(f, "fecha"), desdeId: g(f, "desdeId"), haciaId: g(f, "haciaId"), importe: g(f, "importe"), descripcion: g(f, "descripcion") }, uid), f);
  revalidatePath("/tesoreria");
  return simple(r, "Transferencia registrada.");
}

export async function movimientoDirectoAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const r = await intentar("tesoreria.crear", (uid) => registrarMovimientoDirecto({ fecha: g(f, "fecha"), cuentaId: g(f, "cuentaId"), tipo: g(f, "tipo"), categoria: g(f, "categoria"), importe: g(f, "importe"), descripcion: g(f, "descripcion"), referencia: g(f, "referencia"), centroCosto: g(f, "centroCosto") }, uid), f);
  revalidatePath("/tesoreria");
  return simple(r, g(f, "tipo") === "GASTO" ? "Gasto registrado." : "Ingreso registrado.");
}

/** FB-282: sacar plata de la caja imputándola a un adelanto de chofer o a un gasto de equipo. */
export async function egresoCajaAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const destino = g(f, "destino");
  const r = await intentar(["tesoreria.crear"], async (uid) => {
    await requerirPermiso(destino === "ADELANTO" ? "adelantos.crear" : "gastos_flota.crear");
    return egresoCajaImputado({ fecha: g(f, "fecha"), cuentaId: g(f, "cuentaId"), destino, importe: g(f, "importe"), descripcion: g(f, "descripcion"), choferId: g(f, "choferId"), equipoId: g(f, "equipoId"), categoriaGastoId: g(f, "categoriaGastoId"), proveedorId: g(f, "proveedorId"), numeroFactura: g(f, "numeroFactura"), referencia: g(f, "referencia"), ctg: g(f, "ctg"), tipoGasto: g(f, "tipoGasto") }, uid);
  }, f).catch((e) => ({ mensaje: (e as Error).message }));
  revalidatePath("/tesoreria"); revalidatePath("/adelantos"); revalidatePath("/gastos-flota");
  return simple(r, destino === "ADELANTO" ? "Adelanto registrado y descontado de la caja." : "Gasto registrado (gasto del equipo) y descontado de la caja.");
}

/** FB-288: vista previa del viaje de ese CTG (para el gasto de viaje desde la caja). */
export async function viajePorCtgAccion(ctg: string) {
  await requerirPermiso("tesoreria.crear");
  return viajePorCtg(ctg);
}

/** FB-283: asociar a la caja adelantos ya cargados (solo Administrador: tesoreria.configurar). */
export async function asociarAdelantosAccion(_p: EstadoFin, f: FormData): Promise<EstadoFin> {
  const ids = f.getAll("adelantoId").map((x) => Number(x));
  const r = await intentar("tesoreria.configurar", (uid) => asociarAdelantosCaja(Number(g(f, "cuentaId")), ids, uid), f);
  revalidatePath("/tesoreria");
  const x = r as { ok?: boolean; cantidad?: number };
  return simple(r, `${x.cantidad ?? 0} adelanto${x.cantidad === 1 ? "" : "s"} asociado${x.cantidad === 1 ? "" : "s"} a la caja.`);
}

export async function anularMovimientoAccion(id: number, _p: EstadoFin, f: FormData): Promise<EstadoFin> {
  // FB-319: solo movimientos de una caja / banco habilitado
  const mov = await prisma.movimientoTesoreria.findUnique({ where: { id }, select: { cuentaId: true } });
  const r = await intentar("tesoreria.anular", async (uid) => {
    const yo = await requerirPermiso("tesoreria.anular");
    if (mov && !puedeVerCuenta(yo, mov.cuentaId)) return { error: "No tenés habilitada esa caja o banco" };
    return anularMovimiento(id, g(f, "motivo"), uid);
  });
  revalidatePath("/tesoreria");
  return simple(r, "Movimiento anulado.");
}

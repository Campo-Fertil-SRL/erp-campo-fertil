// Cuentas corrientes de clientes y proveedores: SALDO ANTERIOR + DÉBITOS − CRÉDITOS = SALDO ACTUAL,
// deuda por antigüedad (vencimientos). Se calcula siempre desde los comprobantes y cobranzas/pagos (no se guarda un saldo aparte).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { TRAMOS, nombreComprobante, numeroOrdenPago, numeroRecibo, resumenCuentaCorriente, tramoVencimiento, type MovimientoCC, type TramoVencimiento } from "./calculos";
import { d, hoyUtc } from "./comun";
import { pendientesVenta } from "./ventas";
import { pendientesCompra } from "./proveedores";

const cero = () => new Decimal(0);

export async function movimientosCCCliente(clienteId: number): Promise<MovimientoCC[]> {
  const [comps, cobs] = await Promise.all([
    prisma.comprobanteCliente.findMany({ where: { clienteId, estado: "EMITIDO" } }),
    prisma.cobranza.findMany({ where: { clienteId, anulada: false } }),
  ]);
  return [
    ...comps.map((c) => ({
      id: `c${String(c.id).padStart(9, "0")}`, fecha: c.fecha, tipo: c.tipo, descripcion: `${nombreComprobante(c)}${c.concepto ? ` · ${c.concepto}` : ""}`,
      debito: c.tipo === "NOTA_CREDITO" ? cero() : d(c.total), credito: c.tipo === "NOTA_CREDITO" ? d(c.total) : cero(), href: `/facturas/${c.id}`,
    })),
    ...cobs.map((c) => ({ id: `r${String(c.id).padStart(9, "0")}`, fecha: c.fecha, tipo: "COBRANZA", descripcion: `Cobranza ${numeroRecibo(c.numero)}`, debito: cero(), credito: d(c.importe), href: `/cobranzas/${c.id}` })),
  ];
}

export async function movimientosCCProveedor(proveedorId: number): Promise<MovimientoCC[]> {
  const [comps, pagos] = await Promise.all([
    prisma.comprobanteProveedor.findMany({ where: { proveedorId, estado: "REGISTRADO" } }),
    prisma.pago.findMany({ where: { proveedorId, anulado: false } }),
  ]);
  // Para proveedores el débito es lo que la empresa debe (facturas, ND) y el crédito lo que la cancela (NC, pagos).
  return [
    ...comps.map((c) => ({
      id: `c${String(c.id).padStart(9, "0")}`, fecha: c.fecha, tipo: c.tipo, descripcion: `${nombreComprobante(c)}${c.concepto ? ` · ${c.concepto}` : ""}`,
      debito: c.tipo === "NOTA_CREDITO" ? cero() : d(c.total), credito: c.tipo === "NOTA_CREDITO" ? d(c.total) : cero(), href: `/facturas-proveedores/${c.id}`,
    })),
    ...pagos.map((p) => ({ id: `p${String(p.id).padStart(9, "0")}`, fecha: p.fecha, tipo: "PAGO", descripcion: `Pago ${numeroOrdenPago(p.numero)}`, debito: cero(), credito: d(p.importe), href: `/pagos/${p.id}` })),
  ];
}

export async function cuentaCorrienteCliente(clienteId: number, desde: Date | null, hasta: Date | null) {
  return resumenCuentaCorriente(await movimientosCCCliente(clienteId), desde, hasta);
}
export async function cuentaCorrienteProveedor(proveedorId: number, desde: Date | null, hasta: Date | null) {
  return resumenCuentaCorriente(await movimientosCCProveedor(proveedorId), desde, hasta);
}

export interface FilaDeuda { id: number; nombre: string; saldo: Decimal; vencido: Decimal; porTramo: Record<TramoVencimiento, Decimal>; proximoVencimiento: Date | null; comprobantesPendientes: number }

function agrupar(pend: { id: number; nombre: string; pendiente: Decimal; vencimiento: Date | null }[], saldos: Map<number, { nombre: string; saldo: Decimal }>): FilaDeuda[] {
  const hoy = hoyUtc();
  const filas = new Map<number, FilaDeuda>();
  const fila = (id: number, nombre: string) => {
    if (!filas.has(id)) filas.set(id, { id, nombre, saldo: saldos.get(id)?.saldo ?? cero(), vencido: cero(), porTramo: Object.fromEntries(Object.keys(TRAMOS).map((k) => [k, cero()])) as Record<TramoVencimiento, Decimal>, proximoVencimiento: null, comprobantesPendientes: 0 });
    return filas.get(id)!;
  };
  for (const p of pend) {
    if (p.pendiente.lte(0)) continue;
    const f = fila(p.id, p.nombre);
    const t = tramoVencimiento(p.vencimiento, hoy);
    f.porTramo[t] = f.porTramo[t].add(p.pendiente);
    if (t !== "A_VENCER") f.vencido = f.vencido.add(p.pendiente);
    else if (p.vencimiento && (!f.proximoVencimiento || p.vencimiento < f.proximoVencimiento)) f.proximoVencimiento = p.vencimiento;
    f.comprobantesPendientes++;
  }
  for (const [id, s] of saldos) if (!s.saldo.eq(0)) fila(id, s.nombre);
  return [...filas.values()].sort((a, b) => b.saldo.cmp(a.saldo));
}

/** Deuda de cada cliente: saldo de cuenta corriente, vencido y por tramo de antigüedad. */
export async function deudaClientes() {
  const [pend, comps, cobs, clientes] = await Promise.all([
    pendientesVenta({}),
    prisma.comprobanteCliente.groupBy({ by: ["clienteId", "tipo"], where: { estado: "EMITIDO" }, _sum: { total: true } }),
    prisma.cobranza.groupBy({ by: ["clienteId"], where: { anulada: false }, _sum: { importe: true } }),
    prisma.cliente.findMany({ select: { id: true, razonSocial: true } }),
  ]);
  const saldos = new Map<number, { nombre: string; saldo: Decimal }>();
  const acum = (id: number, v: Decimal) => { const n = clientes.find((c) => c.id === id)?.razonSocial ?? `#${id}`; saldos.set(id, { nombre: n, saldo: (saldos.get(id)?.saldo ?? cero()).add(v) }); };
  for (const c of comps) acum(c.clienteId, c.tipo === "NOTA_CREDITO" ? d(c._sum.total).neg() : d(c._sum.total));
  for (const c of cobs) acum(c.clienteId, d(c._sum.importe).neg());
  return agrupar(pend.map((p) => ({ id: p.comprobante.clienteId, nombre: p.comprobante.cliente.razonSocial, pendiente: p.pendiente, vencimiento: p.comprobante.vencimiento })), saldos);
}

/** Deuda con cada proveedor: saldo, vencido y por tramo. */
export async function deudaProveedores() {
  const [pend, comps, pagos, proveedores] = await Promise.all([
    pendientesCompra({}),
    prisma.comprobanteProveedor.groupBy({ by: ["proveedorId", "tipo"], where: { estado: "REGISTRADO" }, _sum: { total: true } }),
    prisma.pago.groupBy({ by: ["proveedorId"], where: { anulado: false }, _sum: { importe: true } }),
    prisma.proveedor.findMany({ select: { id: true, razonSocial: true } }),
  ]);
  const saldos = new Map<number, { nombre: string; saldo: Decimal }>();
  const acum = (id: number, v: Decimal) => { const n = proveedores.find((c) => c.id === id)?.razonSocial ?? `#${id}`; saldos.set(id, { nombre: n, saldo: (saldos.get(id)?.saldo ?? cero()).add(v) }); };
  for (const c of comps) acum(c.proveedorId, c.tipo === "NOTA_CREDITO" ? d(c._sum.total).neg() : d(c._sum.total));
  for (const p of pagos) acum(p.proveedorId, d(p._sum.importe).neg());
  return agrupar(pend.map((p) => ({ id: p.comprobante.proveedorId, nombre: p.comprobante.proveedor.razonSocial, pendiente: p.pendiente, vencimiento: p.comprobante.vencimiento })), saldos);
}

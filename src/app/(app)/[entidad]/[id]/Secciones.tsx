import Link from "next/link";
import { prisma } from "@/lib/db";
import { tn, num, fecha, pesos, totalDosMonedas } from "@/lib/formato";
import { infoEstadoOC, numeroOrden } from "@/lib/compras/calculos";
import { CATEGORIA_A_SLUG } from "@/lib/flota/estados";
import { Insignia } from "@/components/ui";

export async function SeccionChofer({ choferId }: { choferId: number }) {
  const unidades = await prisma.unidad.findMany({ where: { choferId, activo: true }, include: { camion: { include: { estado: true } }, acoplado: true } });
  const chofer = await prisma.chofer.findUniqueOrThrow({ where: { id: choferId } });
  const sinSueldo = chofer.modalidadLiquidacion?.startsWith("SUELDO_FIJO") && !(Number(chofer.sueldoFijo) > 0);
  return (
    <section className="tarjeta mt-5 p-4 md:p-5">
      {sinSueldo && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">⚠ Ficha incompleta: la modalidad es con sueldo fijo pero falta el importe del sueldo (hasta cargarlo, la liquidación no lo suma).</p>}
      <h2 className="mb-2 text-sm font-semibold">Equipo habitual</h2>
      {unidades.length === 0 ? (
        <p className="text-sm text-gray-500">No tiene equipo habitual. Se asigna desde Flota → Equipos (campo “Chofer habitual”).</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {unidades.map((e) => (
            <li key={e.id}><Link className="text-marca-700 hover:underline" href={`/unidades/${e.id}`}>{e.nombre}</Link>: {e.camion.patente ?? e.camion.interno}{e.acoplado ? ` + ${e.acoplado.patente ?? e.acoplado.interno}` : ""} <Insignia color={e.camion.estado.color}>{e.camion.estado.nombre}</Insignia></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export async function SeccionCosecha({ cosechaId }: { cosechaId: number }) {
  const c = await prisma.cosecha.findUniqueOrThrow({ where: { id: cosechaId }, include: { siembra: true, viajes: { where: { estado: { not: "CANCELADO" } }, include: { camion: true, destino: true }, orderBy: { fecha: "asc" } } } });
  const tnViajes = c.viajes.reduce((a, v) => a + Number(v.toneladas ?? 0), 0);
  return (
    <section className="tarjeta mt-5 p-4 text-sm">
      <p className="mb-2">Siembra: <Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}`}>{c.siembra.nombre}</Link></p>
      <h2 className="mb-2 font-semibold">Viajes que transportan esta cosecha ({c.viajes.length}) · {num(tnViajes)} t de {num(c.toneladas)} t</h2>
      {c.viajes.length === 0 ? <p className="text-gray-500">Para vincular un viaje, elegí esta cosecha en el campo “Cosecha” del viaje.</p> : (
        <ul className="space-y-1">{c.viajes.map((v) => <li key={v.id}><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>V-{String(v.numero).padStart(5, "0")}</Link> · {tn(v.toneladas)} t → {v.destino.nombre} · {v.tipoTransporte === "CONTRATADO" ? "contratado" : v.camion?.patente ?? v.camion?.interno ?? "propio"}</li>)}</ul>
      )}
    </section>
  );
}

/** Proveedor: sus órdenes de compra y lo comprado (Etapa 6). La cuenta corriente llega en la Etapa 7. */
export async function SeccionProveedor({ proveedorId, puedeVer, verCuenta = false }: { proveedorId: number; puedeVer: boolean; verCuenta?: boolean }) {
  if (!puedeVer) return null;
  const [ordenes, recibido] = await Promise.all([
    prisma.ordenCompra.findMany({ where: { proveedorId }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 20 }),
    prisma.recepcionItem.findMany({ where: { recepcion: { orden: { proveedorId } } }, select: { cantidad: true, costoUnitario: true } }),
  ]);
  const totalRecibido = recibido.reduce((t, r) => t + Number(r.cantidad) * Number(r.costoUnitario), 0);
  return (
    <section className="tarjeta mb-5 p-4 text-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Órdenes de compra</h2>
        <span className="text-gray-500">Mercadería recibida (neto): {pesos(totalRecibido)}{verCuenta && <> · <Link className="text-marca-700 hover:underline" href={`/cuentas-corrientes/proveedores/${proveedorId}`}>cuenta corriente</Link></>}</span>
      </div>
      {ordenes.length === 0 ? <p className="text-gray-500">Sin órdenes de compra.</p> : (
        <ul className="space-y-1">
          {ordenes.map((o) => { const e = infoEstadoOC(o.estado); return <li key={o.id}><Link className="text-marca-700 hover:underline" href={`/compras/${o.id}`}>{numeroOrden(o.numero)}</Link> · {fecha(o.fecha)} · {totalDosMonedas(o.total, o.totalUsd)} <Insignia color={e.color}>{e.nombre}</Insignia></li>; })}
        </ul>
      )}
    </section>
  );
}

/** Cliente: saldo de su cuenta corriente y accesos a facturar/cobrar (Etapa 7). */
export async function SeccionCliente({ clienteId, permisos }: { clienteId: number; permisos: string[] }) {
  if (!permisos.includes("cuentas_corrientes.ver")) return null;
  const { cuentaCorrienteCliente } = await import("@/lib/finanzas/cuentaCorriente");
  const [r, sinFacturar] = await Promise.all([cuentaCorrienteCliente(clienteId, null, null), prisma.viaje.aggregate({ where: { clienteId, estado: "FINALIZADO", facturaId: null, importe: { gt: 0 }, cliente: { interno: false } }, _count: true, _sum: { importe: true } })]);
  return (
    <section className="tarjeta mb-5 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div>
        <p className="text-gray-500">Saldo de cuenta corriente</p>
        <p className={`text-xl font-semibold ${r.actual.lt(0) ? "text-green-700" : ""}`}>{pesos(r.actual.toString())}</p>
        {sinFacturar._count > 0 && <p className="text-amber-700">{sinFacturar._count} viaje(s) finalizados sin facturar ({pesos(sinFacturar._sum.importe ?? 0)} sin IVA)</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={`/cuentas-corrientes/clientes/${clienteId}`} className="btn-secundario">Ver cuenta corriente</Link>
        {permisos.includes("facturacion.crear") && <Link href={`/facturas/nueva?cliente=${clienteId}`} className="btn-secundario">Facturar</Link>}
        {permisos.includes("cobranzas.crear") && <Link href={`/cobranzas/nueva?cliente=${clienteId}`} className="btn-primario">Registrar cobranza</Link>}
      </div>
    </section>
  );
}

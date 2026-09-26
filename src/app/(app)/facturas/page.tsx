import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { TIPOS_COMPROBANTE, nombreComprobante } from "@/lib/finanzas/calculos";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Facturación" };

export default async function Facturas({ searchParams }: { searchParams: Promise<{ cliente?: string; tipo?: string; estado?: string }> }) {
  const u = await requerirPermisoPagina("facturacion.ver");
  const sp = await searchParams;
  const inicioMes = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const where: Record<string, unknown> = {};
  if (sp.cliente) where.clienteId = Number(sp.cliente);
  if (sp.tipo) where.tipo = sp.tipo;
  if (sp.estado === "ANULADO") where.estado = "ANULADO";
  const [comps, clientes, pend, mes, sinFacturar] = await Promise.all([
    prisma.comprobanteCliente.findMany({ where, include: { cliente: true, _count: { select: { viajes: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 300 }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    pendientesVenta({}),
    prisma.comprobanteCliente.groupBy({ by: ["tipo"], where: { estado: "EMITIDO", fecha: { gte: inicioMes } }, _sum: { total: true } }),
    prisma.viaje.aggregate({ where: { estado: "FINALIZADO", facturaId: null, importe: { gt: 0 } }, _count: true, _sum: { importe: true } }),
  ]);
  const pendienteDe = new Map(pend.map((p) => [p.comprobante.id, p.pendiente]));
  const hoy = new Date();
  const totalPend = pend.reduce((t, p) => t + Number(p.pendiente), 0);
  const vencido = pend.filter((p) => p.comprobante.vencimiento && p.comprobante.vencimiento < hoy).reduce((t, p) => t + Number(p.pendiente), 0);
  const facturadoMes = mes.reduce((t, m) => t + (m.tipo === "NOTA_CREDITO" ? -1 : 1) * Number(m._sum.total ?? 0), 0);
  let lista = comps;
  if (sp.estado === "PENDIENTE") lista = comps.filter((c) => Number(pendienteDe.get(c.id) ?? 0) > 0);
  const puede = tienePermiso(u, "facturacion.crear");
  return (
    <>
      <Encabezado titulo="Facturación" subtitulo="Facturas, notas de débito y crédito a clientes">
        {puede && <Link href="/facturas/nueva?tipo=NOTA_CREDITO" className="btn-secundario">+ Nota de crédito</Link>}
        {puede && <Link href="/facturas/nueva" className="btn-primario">+ Nueva factura</Link>}
      </Encabezado>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Facturado del mes" valor={pesos(facturadoMes)} detalle="con IVA, neto de notas de crédito" />
        <Kpi titulo="Pendiente de cobro" valor={pesos(totalPend)} href="/cuentas-corrientes" />
        <Kpi titulo="Vencido" valor={pesos(vencido)} href="/cuentas-corrientes" />
        <Kpi titulo="Viajes sin facturar" valor={sinFacturar._count} detalle={pesos(sinFacturar._sum.importe ?? 0) + " sin IVA"} href={puede ? "/facturas/nueva" : undefined} />
      </div>
      <form className="mb-3 flex flex-wrap gap-2">
        <select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos los clientes</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select>
        <select name="tipo" defaultValue={sp.tipo ?? ""} className="input w-auto"><option value="">Todos los tipos</option>{Object.entries(TIPOS_COMPROBANTE).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}</select>
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos</option><option value="PENDIENTE">Con saldo pendiente</option><option value="ANULADO">Anulados</option></select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <section className="tarjeta overflow-x-auto">
        {lista.length === 0 ? <Vacio>No hay comprobantes{Object.keys(sp).length ? " con estos filtros" : ""}.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th>Vence</th><th className="text-right">Total</th><th className="text-right">Pendiente</th><th></th></tr></thead>
            <tbody>
              {lista.map((c) => {
                const p = pendienteDe.get(c.id);
                const vencida = p && p.gt(0) && c.vencimiento && c.vencimiento < hoy;
                return (
                  <tr key={c.id} className={c.estado === "ANULADO" ? "text-gray-400 line-through" : ""}>
                    <td className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/facturas/${c.id}`}>{nombreComprobante(c)}</Link>{c._count.viajes > 0 && <span className="ml-1 text-xs text-gray-500">({c._count.viajes} viajes)</span>}</td>
                    <td className="whitespace-nowrap">{fecha(c.fecha)}</td>
                    <td>{c.cliente.razonSocial}</td>
                    <td className={`whitespace-nowrap ${vencida ? "text-red-700" : ""}`}>{fecha(c.vencimiento)}</td>
                    <td className="text-right">{c.tipo === "NOTA_CREDITO" ? "−" : ""}{pesos(c.total)}</td>
                    <td className="text-right">{p ? pesos(p.toString()) : "—"}</td>
                    <td>{c.estado === "ANULADO" ? <Insignia color="red">Anulado</Insignia> : vencida ? <Insignia color="orange">Vencida</Insignia> : p && p.lte(0) ? <Insignia color="green">Cobrada</Insignia> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <p className="mt-2 text-xs text-gray-500">Facturación electrónica: por ahora se carga el número que emite ARCA; la integración directa queda preparada para cuando estén el certificado y el punto de venta web service.</p>
    </>
  );
}

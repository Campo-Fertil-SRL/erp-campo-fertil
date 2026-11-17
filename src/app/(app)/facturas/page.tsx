import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { TIPOS_COMPROBANTE, nombreComprobante } from "@/lib/finanzas/calculos";
import { pendientesVenta } from "@/lib/finanzas/ventas";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Facturación" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "comprobante", titulo: "Comprobante", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "cliente", titulo: "Cliente" }, { clave: "vence", titulo: "Vence" },
  { clave: "viajes", titulo: "Viajes", numerica: true, oculta: true }, { clave: "subtotal", titulo: "Neto", numerica: true, oculta: true }, { clave: "iva", titulo: "IVA", numerica: true, oculta: true },
  { clave: "total", titulo: "Total", numerica: true }, { clave: "pendiente", titulo: "Pendiente", numerica: true }, { clave: "situacion", titulo: "Situación" },
];

export default async function Facturas({ searchParams }: { searchParams: Promise<{ cliente?: string; tipo?: string; estado?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("facturacion.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "facturas", await searchParams, { cliente: ["cliente"], tipo: ["tipo"], estado: ["estado"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "facturas", sp, "/facturas");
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
    prisma.viaje.aggregate({ where: { estado: "FINALIZADO", facturaId: null, importe: { gt: 0 }, cliente: { interno: false } }, _count: true, _sum: { importe: true } }),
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
      <BarraFiltros pantalla="facturas" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "cliente", etiqueta: "Cliente", nodo: <><select name="cliente" defaultValue={sp.cliente ?? ""} className="input w-auto"><option value="">Todos los clientes</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></> },
          { clave: "tipo", etiqueta: "Tipo", nodo: <><select name="tipo" defaultValue={sp.tipo ?? ""} className="input w-auto"><option value="">Todos los tipos</option>{Object.entries(TIPOS_COMPROBANTE).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}</select></> },
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos</option><option value="PENDIENTE">Con saldo pendiente</option><option value="ANULADO">Anulados</option></select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay comprobantes{sp.cliente || sp.tipo || sp.estado ? " con estos filtros" : ""}.</Vacio>}
        filas={lista.map((c) => {
          const p = pendienteDe.get(c.id);
          const vencida = !!(p && p.gt(0) && c.vencimiento && c.vencimiento < hoy);
          const signo = c.tipo === "NOTA_CREDITO" ? -1 : 1;
          const sit = c.estado === "ANULADO" ? "Anulado" : vencida ? "Vencida" : p && p.lte(0) ? "Cobrada" : p ? "Pendiente" : "";
          return {
            id: c.id, clase: c.estado === "ANULADO" ? "text-gray-500 line-through" : undefined,
            celdas: {
              comprobante: cel(<span className="whitespace-nowrap font-medium"><Link className="text-marca-700 hover:underline" href={`/facturas/${c.id}`}>{nombreComprobante(c)}</Link>{c._count.viajes > 0 && <span className="ml-1 text-xs text-gray-500">({c._count.viajes} viajes)</span>}</span>, nombreComprobante(c)),
              fecha: cel(<span className="whitespace-nowrap">{fecha(c.fecha)}</span>, c.fecha),
              cliente: cel(c.cliente.razonSocial),
              vence: cel(<span className={`whitespace-nowrap ${vencida ? "text-red-700" : ""}`}>{fecha(c.vencimiento)}</span>, c.vencimiento),
              viajes: cel(c._count.viajes),
              subtotal: cel(pesos(signo * Number(c.subtotal)), signo * Number(c.subtotal)),
              iva: cel(pesos(signo * Number(c.iva)), signo * Number(c.iva)),
              total: cel(`${signo < 0 ? "−" : ""}${pesos(c.total)}`, signo * Number(c.total)),
              pendiente: cel(p ? pesos(p.toString()) : "—", p ? Number(p) : null),
              situacion: cel(c.estado === "ANULADO" ? <Insignia color="red">Anulado</Insignia> : vencida ? <Insignia color="orange">Vencida</Insignia> : p && p.lte(0) ? <Insignia color="green">Cobrada</Insignia> : null, sit),
            },
          };
        })}
      />
      <p className="mt-2 text-xs text-gray-500">Facturación electrónica: por ahora se carga el número que emite ARCA; la integración directa queda preparada para cuando estén el certificado y el punto de venta web service.</p>
    </>
  );
}

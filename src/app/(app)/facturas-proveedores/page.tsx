import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, pesos } from "@/lib/formato";
import { nombreComprobante } from "@/lib/finanzas/calculos";
import { numeroOrden } from "@/lib/compras/calculos";
import { pendientesCompra } from "@/lib/finanzas/proveedores";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Facturas de proveedores" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "comprobante", titulo: "Comprobante", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "proveedor", titulo: "Proveedor" }, { clave: "orden", titulo: "Orden" },
  { clave: "vence", titulo: "Vence" }, { clave: "subtotal", titulo: "Neto", numerica: true, oculta: true }, { clave: "iva", titulo: "IVA", numerica: true, oculta: true }, { clave: "otros", titulo: "Otros impuestos", numerica: true, oculta: true },
  { clave: "total", titulo: "Total", numerica: true }, { clave: "pendiente", titulo: "Pendiente", numerica: true }, { clave: "situacion", titulo: "Situación" },
];

export default async function FacturasProveedores({ searchParams }: { searchParams: Promise<{ proveedor?: string; estado?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("comprobantes_proveedores.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "facturas-proveedores", await searchParams, { proveedor: ["proveedor"], estado: ["estado"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "facturas-proveedores", sp, "/facturas-proveedores");
  const where: Record<string, unknown> = {};
  if (sp.proveedor) where.proveedorId = Number(sp.proveedor);
  if (sp.estado === "ANULADO") where.estado = "ANULADO";
  const [comps, proveedores, pend] = await Promise.all([
    prisma.comprobanteProveedor.findMany({ where, include: { proveedor: true, ordenCompra: { select: { id: true, numero: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], take: 300 }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    pendientesCompra({}),
  ]);
  const pendienteDe = new Map(pend.map((p) => [p.comprobante.id, p.pendiente]));
  const hoy = new Date(), en7 = new Date(Date.now() + 7 * 86400000);
  const total = pend.reduce((t, p) => t + Number(p.pendiente), 0);
  const vencido = pend.filter((p) => p.comprobante.vencimiento && p.comprobante.vencimiento < hoy).reduce((t, p) => t + Number(p.pendiente), 0);
  const semana = pend.filter((p) => p.comprobante.vencimiento && p.comprobante.vencimiento >= hoy && p.comprobante.vencimiento <= en7).reduce((t, p) => t + Number(p.pendiente), 0);
  const lista = sp.estado === "PENDIENTE" ? comps.filter((c) => Number(pendienteDe.get(c.id) ?? 0) > 0) : comps;
  return (
    <>
      <Encabezado titulo="Facturas de proveedores" subtitulo="Lo que se debe a cada proveedor, con sus vencimientos">
        {tienePermiso(u, "pagos.crear") && <Link href="/pagos/nueva" className="btn-secundario">+ Pago</Link>}
        {tienePermiso(u, "comprobantes_proveedores.crear") && <Link href="/facturas-proveedores/nueva" className="btn-primario">+ Cargar factura</Link>}
      </Encabezado>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Kpi titulo="Deuda con proveedores" valor={pesos(total)} href="/cuentas-corrientes?lado=proveedores" />
        <Kpi titulo="Vencido" valor={pesos(vencido)} />
        <Kpi titulo="Vence en 7 días" valor={pesos(semana)} />
      </div>
      <BarraFiltros pantalla="facturas-proveedores" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "proveedor", etiqueta: "Proveedor", nodo: <><select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></> },
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"><option value="">Todos</option><option value="PENDIENTE">Con saldo pendiente</option><option value="ANULADO">Anulados</option></select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay comprobantes de proveedores.</Vacio>}
        filas={lista.map((c) => {
          const p = pendienteDe.get(c.id);
          const vencida = !!(p && p.gt(0) && c.vencimiento && c.vencimiento < hoy);
          const signo = c.tipo === "NOTA_CREDITO" ? -1 : 1;
          const sit = c.estado === "ANULADO" ? "Anulado" : vencida ? "Vencida" : p && p.lte(0) ? "Pagada" : p ? "Pendiente" : "";
          return {
            id: c.id, clase: c.estado === "ANULADO" ? "text-gray-500 line-through" : undefined,
            celdas: {
              comprobante: cel(<Link className="whitespace-nowrap font-medium text-marca-700 hover:underline" href={`/facturas-proveedores/${c.id}`}>{nombreComprobante(c)}</Link>, nombreComprobante(c)),
              fecha: cel(<span className="whitespace-nowrap">{fecha(c.fecha)}</span>, c.fecha),
              proveedor: cel(c.proveedor.razonSocial),
              orden: cel(c.ordenCompra ? <Link className="text-marca-700 hover:underline" href={`/compras/${c.ordenCompra.id}`}>{numeroOrden(c.ordenCompra.numero)}</Link> : "—", c.ordenCompra?.numero ?? null),
              vence: cel(<span className={`whitespace-nowrap ${vencida ? "text-red-700" : ""}`}>{fecha(c.vencimiento)}</span>, c.vencimiento),
              subtotal: cel(pesos(signo * Number(c.neto)), signo * Number(c.neto)),
              otros: cel(pesos(signo * Number(c.otrosImpuestos)), signo * Number(c.otrosImpuestos)),
              iva: cel(pesos(signo * Number(c.iva)), signo * Number(c.iva)),
              total: cel(`${signo < 0 ? "−" : ""}${pesos(c.total)}`, signo * Number(c.total)),
              pendiente: cel(p ? pesos(p.toString()) : "—", p ? Number(p) : null),
              situacion: cel(c.estado === "ANULADO" ? <Insignia color="red">Anulado</Insignia> : vencida ? <Insignia color="orange">Vencida</Insignia> : p && p.lte(0) ? <Insignia color="green">Pagada</Insignia> : null, sit),
            },
          };
        })}
      />
    </>
  );
}

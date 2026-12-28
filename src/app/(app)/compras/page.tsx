import Link from "next/link";
import { BarraFiltros } from "@/components/BarraFiltros";
import { prepararFiltros } from "@/lib/filtros";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, importeEn, num, pesos } from "@/lib/formato";
import { ESTADOS_OC, ESTADOS_PENDIENTES, infoEstadoOC, numeroOrden } from "@/lib/compras/calculos";
import { reposicion } from "@/lib/compras/ordenes";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";
import { TablaVistas } from "@/components/TablaVistas";
import { vistasPantalla } from "@/lib/vistas";
import { cel, type ColumnaTV } from "@/lib/tabla";

export const metadata = { title: "Compras" };
const COLUMNAS: ColumnaTV[] = [
  { clave: "numero", titulo: "N.º", fija: true }, { clave: "fecha", titulo: "Fecha" }, { clave: "proveedor", titulo: "Proveedor" }, { clave: "destino", titulo: "Destino" },
  { clave: "entrega", titulo: "Entrega prevista", oculta: true }, { clave: "estado", titulo: "Estado" }, { clave: "items", titulo: "Artículos", numerica: true, oculta: true },
  { clave: "recibido", titulo: "Recibido", numerica: true }, { clave: "total", titulo: "Total", numerica: true },
];

export default async function Compras({ searchParams }: { searchParams: Promise<{ estado?: string; proveedor?: string; q?: string; vista?: string }> }) {
  const u = await requerirPermisoPagina("compras.ver");
  // FB-206: filtros que elige cada usuario (los quitados no se aplican)
  const fl = await prepararFiltros(u.id, "compras", await searchParams, { estado: ["estado"], proveedor: ["proveedor"] });
  const sp = fl.sp;
  const vistas = await vistasPantalla(u, "compras", sp, "/compras");
  const where: Record<string, unknown> = {};
  if (sp.estado === "PENDIENTES") where.estado = { in: ESTADOS_PENDIENTES };
  else if (sp.estado) where.estado = sp.estado;
  if (sp.proveedor) where.proveedorId = Number(sp.proveedor);
  const n = Number((sp.q ?? "").replace(/\D/g, ""));
  if (n) where.numero = n;
  const [ordenes, proveedores, porEstado, comprometido, sugerencias] = await Promise.all([
    prisma.ordenCompra.findMany({ where, include: { proveedor: true, deposito: true, items: { select: { cantidad: true, cantidadRecibida: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 200 }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.ordenCompra.groupBy({ by: ["estado"], _count: true }),
    prisma.ordenCompra.groupBy({ by: ["moneda"], where: { estado: { in: ["APROBADA", "EMITIDA", "PARCIAL"] } }, _sum: { total: true } }), // FB-495: por moneda
    reposicion(),
  ]);
  const cuenta = (e: string) => porEstado.find((p) => p.estado === e)?._count ?? 0;
  const puedeCrear = tienePermiso(u, "compras.crear");
  return (
    <>
      <Encabezado titulo="Órdenes de compra" subtitulo="Solicitud → aprobación → emisión → recepción (el stock sube recién al recibir)">
        {tienePermiso(u, "compras.exportar") && <a href="/api/exportar-compras" className="btn-secundario">Exportar</a>}
        {puedeCrear && <Link href="/compras/nueva" className="btn-primario">+ Nueva orden</Link>}
      </Encabezado>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Para aprobar" valor={cuenta("SOLICITADA")} href="/compras?estado=SOLICITADA" />
        <Kpi titulo="Por emitir" valor={cuenta("APROBADA")} href="/compras?estado=APROBADA" />
        <Kpi titulo="Por recibir" valor={cuenta("EMITIDA") + cuenta("PARCIAL")} detalle={cuenta("PARCIAL") ? `${cuenta("PARCIAL")} con entregas parciales` : undefined} href="/compras?estado=PENDIENTES" />
        <Kpi titulo="Comprometido (aprobado sin recibir)" valor={pesos(comprometido.find((c) => c.moneda !== "USD")?._sum.total ?? 0)} detalle={comprometido.find((c) => c.moneda === "USD")?._sum.total ? `y ${importeEn(comprometido.find((c) => c.moneda === "USD")!._sum.total, "USD")} en órdenes en dólares` : undefined} />
      </div>

      {sugerencias.length > 0 && (
        <section className="tarjeta mb-5 overflow-x-auto p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-titulo text-base font-semibold uppercase tracking-wide text-marca-800">Qué comprar ({sugerencias.length})</h2>
            {puedeCrear && <Link href="/compras/nueva?reponer=todos" className="btn-secundario">Armar orden con todos</Link>}
          </div>
          <table className="tabla">
            <thead><tr><th>Artículo</th><th className="text-right">Stock</th><th className="text-right">Ya pedido</th><th className="text-right">Mínimo</th><th className="text-right">Sugerido</th><th></th></tr></thead>
            <tbody>
              {sugerencias.map((s) => (
                <tr key={s.articulo.id}>
                  <td>{s.articulo.nombre}</td>
                  <td className="text-right">{num(s.stock.toString())} {s.articulo.unidad.toLowerCase()}</td>
                  <td className="text-right">{num(s.pedido.toString())}</td>
                  <td className="text-right">{num(s.minimo.toString())}</td>
                  <td className="text-right font-medium">{num(s.sugerido.toString())}</td>
                  <td>{puedeCrear && <Link className="text-xs text-marca-700 hover:underline" href={`/compras/nueva?reponer=${s.articulo.id}`}>Pedir</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-500">Artículos cuyo stock más lo ya pedido (órdenes solicitadas, aprobadas o por recibir) no llega al mínimo configurado.</p>
        </section>
      )}

      <BarraFiltros pantalla="compras" elegidos={fl.elegidos} porDefecto={fl.porDefecto} className="mb-3"
        ocultos={<>{sp.vista && <input type="hidden" name="vista" value={sp.vista} />}</>}
        filtros={[
          { clave: "q", etiqueta: "Buscar", siempre: true, nodo: <><input name="q" defaultValue={sp.q} placeholder="N.º de orden" className="input w-36" /></> },
          { clave: "estado", etiqueta: "Estado", nodo: <><select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto"> <option value="">Todos los estados</option> <option value="PENDIENTES">Pendientes (sin recibir del todo)</option> {Object.entries(ESTADOS_OC).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)} </select></> },
          { clave: "proveedor", etiqueta: "Proveedor", nodo: <><select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></> },
        ]} />
      <TablaVistas
        datos={vistas}
        columnas={COLUMNAS}
        vacio={<Vacio>No hay órdenes de compra{Object.keys(where).length ? " con estos filtros" : ""}.</Vacio>}
        filas={ordenes.map((o) => {
          const info = infoEstadoOC(o.estado);
          const pedido = o.items.reduce((t, i) => t + Number(i.cantidad), 0), recibido = o.items.reduce((t, i) => t + Math.min(Number(i.cantidadRecibida), Number(i.cantidad)), 0);
          const pct = pedido ? Math.round((recibido / pedido) * 100) : null;
          return {
            id: o.id,
            celdas: {
              numero: cel(<Link className="font-medium text-marca-700 hover:underline" href={`/compras/${o.id}`}>{numeroOrden(o.numero)}</Link>, o.numero),
              fecha: cel(<span className="whitespace-nowrap">{fecha(o.fecha)}</span>, o.fecha),
              proveedor: cel(o.proveedor?.razonSocial ?? <span className="text-gray-500">Sin proveedor</span>, o.proveedor?.razonSocial ?? null),
              destino: cel(o.deposito.nombre),
              entrega: cel(<span className="whitespace-nowrap">{fecha(o.fechaEntrega)}</span>, o.fechaEntrega),
              estado: cel(<Insignia color={info.color}>{info.nombre}</Insignia>, info.nombre),
              items: cel(o.items.length),
              recibido: cel(pct === null ? "—" : `${pct} %`, pct),
              total: cel(importeEn(o.total, o.moneda), o.total),
            },
          };
        })}
      />
    </>
  );
}

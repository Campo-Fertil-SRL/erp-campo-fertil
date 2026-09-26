import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fecha, num, pesos } from "@/lib/formato";
import { ESTADOS_OC, ESTADOS_PENDIENTES, infoEstadoOC, numeroOrden } from "@/lib/compras/calculos";
import { reposicion } from "@/lib/compras/ordenes";
import { Encabezado, Insignia, Kpi, Vacio } from "@/components/ui";

export const metadata = { title: "Compras" };

export default async function Compras({ searchParams }: { searchParams: Promise<{ estado?: string; proveedor?: string; q?: string }> }) {
  const u = await requerirPermisoPagina("compras.ver");
  const sp = await searchParams;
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
    prisma.ordenCompra.aggregate({ where: { estado: { in: ["APROBADA", "EMITIDA", "PARCIAL"] } }, _sum: { total: true } }),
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
        <Kpi titulo="Comprometido (aprobado sin recibir)" valor={pesos(comprometido._sum.total ?? 0)} />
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

      <form className="mb-3 flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} placeholder="N.º de orden" className="input w-36" />
        <select name="estado" defaultValue={sp.estado ?? ""} className="input w-auto">
          <option value="">Todos los estados</option>
          <option value="PENDIENTES">Pendientes (sin recibir del todo)</option>
          {Object.entries(ESTADOS_OC).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
        </select>
        <select name="proveedor" defaultValue={sp.proveedor ?? ""} className="input w-auto"><option value="">Todos los proveedores</option>{proveedores.map((p) => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <section className="tarjeta overflow-x-auto">
        {ordenes.length === 0 ? <Vacio>No hay órdenes de compra{Object.keys(where).length ? " con estos filtros" : ""}.</Vacio> : (
          <table className="tabla">
            <thead><tr><th>N.º</th><th>Fecha</th><th>Proveedor</th><th>Destino</th><th>Estado</th><th className="text-right">Recibido</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {ordenes.map((o) => {
                const info = infoEstadoOC(o.estado);
                const pedido = o.items.reduce((t, i) => t + Number(i.cantidad), 0), recibido = o.items.reduce((t, i) => t + Math.min(Number(i.cantidadRecibida), Number(i.cantidad)), 0);
                return (
                  <tr key={o.id}>
                    <td className="font-medium"><Link className="text-marca-700 hover:underline" href={`/compras/${o.id}`}>{numeroOrden(o.numero)}</Link></td>
                    <td className="whitespace-nowrap">{fecha(o.fecha)}</td>
                    <td>{o.proveedor?.razonSocial ?? <span className="text-gray-400">Sin proveedor</span>}</td>
                    <td>{o.deposito.nombre}</td>
                    <td><Insignia color={info.color}>{info.nombre}</Insignia></td>
                    <td className="text-right">{pedido ? `${Math.round((recibido / pedido) * 100)} %` : "—"}</td>
                    <td className="text-right">{pesos(o.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

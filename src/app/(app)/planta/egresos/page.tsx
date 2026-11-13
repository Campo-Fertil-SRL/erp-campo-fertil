import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { prisma } from "@/lib/db";
import { Encabezado, Kpi, Vacio } from "@/components/ui";
import { fecha, num, pesos } from "@/lib/formato";
import { numeroEgreso } from "@/lib/planta/egresos";

export const metadata = { title: "Planta · Egresos" };
const ini = () => new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10); // últimos 60 días

/** Egresos de cereal de la planta (FB-184) con filtros y totales. */
export default async function EgresosPlanta({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("planta.ver");
  const sp = await searchParams;
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : ini();
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(sp.hasta ?? "") ? sp.hasta! : new Date().toISOString().slice(0, 10);
  const where = {
    fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) },
    ...(sp.cereal && /^\d+$/.test(sp.cereal) ? { productoId: Number(sp.cereal) } : {}), ...(sp.titular && /^\d+$/.test(sp.titular) ? { titularId: Number(sp.titular) } : {}),
    ...(sp.anulados === "1" ? {} : { anulado: false }),
  };
  const [egresos, cereales, titulares] = await Promise.all([
    prisma.egresoPlanta.findMany({ where, include: { producto: true, titular: true, silos: { include: { silo: true } } }, orderBy: [{ fecha: "desc" }, { numero: "desc" }], take: 1000 }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.cliente.findMany({ where: { egresosPlanta: { some: {} } }, orderBy: { razonSocial: "asc" } }),
  ]);
  const validos = egresos.filter((e) => !e.anulado);
  const suma = (f: (e: (typeof validos)[number]) => number) => validos.reduce((a, e) => a + f(e), 0);
  return (
    <>
      <Encabezado titulo="Planta · Egresos" subtitulo="Cereal que sale de la planta: de quién es, de qué silo, lo descargado en destino y el flete">
        <Link href="/planta/stock" className="btn-secundario">Stock</Link>
        {tienePermiso(u, "planta.crear") && <Link href="/planta/egresos/nuevo" className="btn-primario">+ Nuevo egreso</Link>}
      </Encabezado>
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-2 p-3">
        <label><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={desde} className="input w-auto" /></label>
        <label><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={hasta} className="input w-auto" /></label>
        <label><span className="etiqueta">Cereal</span><select name="cereal" defaultValue={sp.cereal ?? ""} className="input w-auto"><option value="">Todos</option>{cereales.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label><span className="etiqueta">De quién</span><select name="titular" defaultValue={sp.titular ?? ""} className="input w-56"><option value="">Todos</option>{titulares.map((c) => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}</select></label>
        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="anulados" value="1" defaultChecked={sp.anulados === "1"} /> Ver anulados</label>
        <button className="btn-secundario">Filtrar</button>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi titulo="Egresos" valor={validos.length} detalle={`${validos.filter((e) => e.directo).length} directo`} />
        <Kpi titulo="Kg netos que salieron" valor={num(suma((e) => e.kgNetos))} />
        <Kpi titulo="Kg descargados en destino" valor={num(suma((e) => e.kgDescargados ?? 0))} detalle={`${validos.filter((e) => e.kgDescargados === null).length} sin cargar`} />
        <Kpi titulo="Flete (total con IVA)" valor={pesos(suma((e) => Number(e.totalFlete ?? 0)))} />
      </div>
      <div className="tarjeta overflow-x-auto p-0">
        {egresos.length === 0 ? <div className="p-4"><Vacio>No hay egresos con esos filtros.</Vacio></div> : (
          <table className="tabla text-sm">
            <thead><tr><th>N°</th><th>Fecha</th><th>Cereal</th><th>De quién</th><th>CP / CTG</th><th>Silo(s)</th><th>Transporte / chofer</th><th>Destino</th><th className="text-right">Kg netos</th><th className="text-right">Desc. destino</th><th className="text-right">Aplicados</th><th className="text-right">Flete</th><th>Factura</th></tr></thead>
            <tbody>
              {egresos.map((e) => (
                <tr key={e.id} className={e.anulado ? "opacity-50 line-through" : ""}>
                  <td className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={`/planta/egresos/${e.id}`}>{numeroEgreso(e.numero)}</Link></td>
                  <td className="whitespace-nowrap">{fecha(e.fecha)}</td>
                  <td>{e.producto.nombre}</td>
                  <td>{e.titular.razonSocial}</td>
                  <td className="text-xs">{[e.cartaPorte, e.ctg].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="text-xs">{e.directo ? "directo" : e.silos.map((z) => `${z.silo.nombre}${e.silos.length > 1 ? ` (${num(z.kg)})` : ""}`).join(", ")}</td>
                  <td className="text-xs">{[e.transporte, e.chofer].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="text-xs">{e.destino ?? "—"}</td>
                  <td className="text-right font-medium">{num(e.kgNetos)}</td>
                  <td className="text-right">{e.kgDescargados != null ? num(e.kgDescargados) : "—"}</td>
                  <td className="text-right">{e.kgAplicados != null ? num(e.kgAplicados) : "—"}</td>
                  <td className="text-right">{e.totalFlete != null ? pesos(e.totalFlete) : "—"}</td>
                  <td className="text-xs">{e.facturaFlete ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

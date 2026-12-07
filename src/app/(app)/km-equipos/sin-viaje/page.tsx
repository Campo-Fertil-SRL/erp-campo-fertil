import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado, Insignia, Vacio } from "@/components/ui";
import { fecha, num } from "@/lib/formato";
import { kmSinViaje, KM_MINIMO_DIA } from "@/lib/flota/kmSinViaje";
import { nombreUnidad } from "@/lib/flota/choferCamion";
import { mesIso } from "@/lib/flota/kmMensual";

export const metadata = { title: "Km del GPS sin viaje" };
const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const etiquetaMes = (m: string) => `${NOMBRE_MES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** FB-174: km del GPS que no tienen un viaje cargado (por mes y, si se importó el detalle diario, por día). */
export default async function KmSinViaje({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; camion?: string; todos?: string }> }) {
  await requerirPermisoPagina("km_equipos.ver");
  const sp = await searchParams;
  const hoy = new Date();
  const actual = mesIso(hoy);
  const hace2 = mesIso(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 2, 1)));
  const desde = /^\d{4}-\d{2}$/.test(sp.desde ?? "") ? sp.desde! : hace2;
  const hasta = /^\d{4}-\d{2}$/.test(sp.hasta ?? "") && sp.hasta! >= desde ? sp.hasta! : actual < desde ? desde : actual;
  const camionId = /^\d+$/.test(sp.camion ?? "") ? Number(sp.camion) : null;
  const soloRevisar = sp.todos !== "1";
  const [r, todos] = await Promise.all([kmSinViaje(desde, hasta, camionId), prisma.equipo.findMany({ where: { categoria: "CAMION" }, orderBy: [{ activo: "desc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, activo: true } })]);
  const nombre = new Map(r.camiones.map((c) => [c.id, nombreUnidad(c)]));
  const dias = soloRevisar ? r.dias.filter((d) => d.revisar) : r.dias;
  return (
    <>
      <Encabezado titulo="Km del GPS sin viaje" subtitulo="Para revisar si falta cargar algún viaje: km del GPS contra los km de los viajes cargados de cada camión" volver="/km-equipos">
        {/* FB-341: un solo PDF con todos los camiones (o el elegido), con estos mismos filtros */}
        <a href={`/api/km-sin-viaje/pdf?${new URLSearchParams({ desde, hasta, ...(camionId ? { camion: String(camionId) } : {}), ...(soloRevisar ? {} : { todos: "1" }) })}`} target="_blank" className="btn-primario">Descargar PDF</a>
        <Link href="/importar/flota?solapa=km" className="btn-secundario">Importar informe del GPS</Link>
      </Encabezado>
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="block"><span className="etiqueta">Camión</span>
          <select name="camion" defaultValue={camionId ?? ""} className="input w-64"><option value="">Todos</option>{todos.map((c) => <option key={c.id} value={c.id}>{nombreUnidad(c)}{c.activo ? "" : " (inactivo)"}</option>)}</select>
        </label>
        <label className="block"><span className="etiqueta">Desde</span><input type="month" name="desde" defaultValue={desde} className="input w-40" /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="month" name="hasta" defaultValue={hasta} className="input w-40" /></label>
        <label className="flex items-center gap-1.5 self-center text-sm"><input type="checkbox" name="todos" value="1" defaultChecked={!soloRevisar} className="h-4 w-4 accent-marca-600" /> Ver todos los días (no solo los a revisar)</label>
        <button className="btn-primario">Ver</button>
      </form>

      <section className="tarjeta mb-5 overflow-x-auto p-0">
        <h2 className="px-4 pt-4 text-lg font-semibold">Por mes</h2>
        <p className="px-4 pb-2 text-sm text-gray-600">Km del GPS del mes menos los km de los viajes del camión (km reales; si no, CTG/RTO o estimados; más el regreso vacío). Una diferencia grande puede ser un viaje sin cargar.</p>
        {!r.meses.length ? <div className="p-4"><Vacio>Sin km ni viajes en el período.</Vacio></div> : (
          <table className="tabla">
            <thead><tr><th>Camión</th><th>Mes</th><th className="text-right">Km GPS</th><th className="text-right">Viajes</th><th className="text-right">Km de los viajes</th><th className="text-right">Km sin viaje</th><th className="text-right">% sin viaje</th><th>Detalle por día</th></tr></thead>
            <tbody>
              {r.meses.map((m) => {
                const pct = m.kmGps && m.diferencia !== null ? Math.round((m.diferencia / m.kmGps) * 1000) / 10 : null;
                return (
                  <tr key={`${m.camionId}-${m.mes}`}>
                    <td className="whitespace-nowrap font-medium">{nombre.get(m.camionId)}</td><td className="whitespace-nowrap">{etiquetaMes(m.mes)}</td>
                    <td className="text-right">{m.kmGps !== null ? num(m.kmGps) : <span className="text-gray-500">sin GPS</span>}</td>
                    <td className="text-right">{m.viajes}</td><td className="text-right">{num(m.kmViajes)}</td>
                    <td className={`text-right font-semibold ${m.diferencia !== null && m.diferencia > 0 ? "text-amber-800" : ""}`}>{m.diferencia !== null ? num(m.diferencia) : "—"}</td>
                    <td className="text-right">{pct !== null ? `${num(pct)} %` : "—"}</td>
                    <td className="text-xs">{m.conDetalle ? "Sí (abajo)" : <span className="text-gray-600">No: volvé a importar el informe diario de ese mes</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="tarjeta overflow-x-auto p-0">
        <h2 className="px-4 pt-4 text-lg font-semibold">Por día{soloRevisar ? " (a revisar)" : ""}</h2>
        <p className="px-4 pb-2 text-sm text-gray-600">Días con {KM_MINIMO_DIA} km o más en el GPS y ningún viaje cargado ese día. Si hubo un viaje el día anterior puede ser su continuación o su regreso. Solo los meses importados con el informe diario del GPS.</p>
        {!dias.length ? <div className="p-4"><Vacio>{r.dias.length ? "No hay días para revisar en el período." : "No hay detalle por día: importá el informe diario del GPS (Entidad, Fecha, Distancia) de los meses que quieras revisar."}</Vacio></div> : (
          <table className="tabla">
            <thead><tr><th>Camión</th><th>Fecha</th><th className="text-right">Km GPS</th><th>Viajes de ese día</th><th className="text-right">Km de los viajes</th><th>Revisar</th></tr></thead>
            <tbody>
              {dias.map((d) => (
                <tr key={`${d.camionId}-${d.fecha}`}>
                  <td className="whitespace-nowrap font-medium">{nombre.get(d.camionId)}</td><td className="whitespace-nowrap">{fecha(new Date(`${d.fecha}T00:00:00Z`))}</td>
                  <td className="text-right">{num(d.kmGps)}</td>
                  <td>{d.viajes.length ? d.viajes.map((v) => <div key={v.id}><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>{v.numero}</Link> <span className="text-xs text-gray-600">{v.recorrido}</span></div>) : "—"}</td>
                  <td className="text-right">{d.viajes.length ? num(d.kmViajes) : "—"}</td>
                  <td>{d.revisar === "sin_viaje" ? <Insignia color="red">Sin viaje</Insignia> : d.revisar === "dia_anterior" ? <Insignia color="amber">Sin viaje (hubo uno el día anterior)</Insignia> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

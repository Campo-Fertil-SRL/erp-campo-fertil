import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { periodoDe, periodosRapidos } from "@/lib/costos/periodo";
import { fecha } from "@/lib/formato";
import { NOMBRES_FILTRO, faltantes, filtrosDe, reportePorId, type FiltroId } from "@/lib/reportes/catalogo";
import { opcionesFiltros } from "@/lib/reportes/opciones";
import { esNumerica, textoCelda } from "@/lib/reportes/salida";
import { Aviso, Encabezado, Vacio } from "@/components/ui";

const MAX_PANTALLA = 500;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: reportePorId((await params).id)?.nombre ?? "Reporte" };
}

export default async function Reporte({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("reportes.ver");
  const r = reportePorId((await params).id);
  if (!r) notFound();
  if (!tienePermiso(u, r.permisos)) redirect("/sin-acceso");
  const sp = await searchParams;
  const opciones = await opcionesFiltros(r.filtros);
  // Campaña obligatoria: por defecto, la más reciente
  if (r.obligatorios?.includes("campania") && !sp.campania && opciones.campania?.length) sp.campania = String(opciones.campania[0].id);
  const p = periodoDe(sp);
  const f = filtrosDe(sp, p);
  const falta = faltantes(r, f);
  const res = falta.length ? null : await r.generar(f);
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
  if (r.filtros.includes("periodo")) { qs.set("desde", p.desde.toISOString().slice(0, 10)); qs.set("hasta", p.hasta.toISOString().slice(0, 10)); }
  const exporta = tienePermiso(u, "reportes.exportar");
  const otros = r.filtros.filter((x): x is Exclude<FiltroId, "periodo"> => x !== "periodo");
  const hoyIso = new Date().toISOString().slice(0, 10);
  const conPeriodo = (d: string, h: string) => { const q = new URLSearchParams(qs); q.set("desde", d); q.set("hasta", h); return `?${q}`; };

  return (
    <>
      <Encabezado titulo={r.nombre} subtitulo={r.descripcion} volver="/reportes">
        {exporta && res && <>
          <a href={`/api/reportes/${r.id}?${qs}&formato=csv`} className="btn-secundario">Descargar Excel (CSV)</a>
          <a href={`/api/reportes/${r.id}?${qs}&formato=pdf`} className="btn-secundario" target="_blank" rel="noopener">Descargar PDF</a>
        </>}
      </Encabezado>
      <form className="tarjeta mb-4 flex flex-wrap items-end gap-3 p-4">
        {r.filtros.includes("periodo") && <>
          <label className="block"><span className="etiqueta">Desde</span><input type="date" name="desde" defaultValue={p.desde.toISOString().slice(0, 10)} className="input" /></label>
          <label className="block"><span className="etiqueta">Hasta</span><input type="date" name="hasta" defaultValue={p.hasta.toISOString().slice(0, 10)} className="input" /></label>
        </>}
        {otros.map((k) => k === "fecha"
          ? <label key={k} className="block"><span className="etiqueta">{NOMBRES_FILTRO[k]}</span><input type="date" name="fecha" defaultValue={sp.fecha ?? hoyIso} className="input" /></label>
          : k === "viaje"
          ? <label key={k} className="block"><span className="etiqueta">{NOMBRES_FILTRO[k]}</span><input type="number" min={1} name="viaje" defaultValue={sp.viaje ?? ""} placeholder="ej. 125" className="input w-28" /></label>
          : <label key={k} className="block min-w-44"><span className="etiqueta">{NOMBRES_FILTRO[k]}{r.obligatorios?.includes(k) ? " *" : ""}</span>
              <select name={k} defaultValue={sp[k] ?? ""} className="input">
                {!r.obligatorios?.includes(k) && <option value="">Todos</option>}
                {r.obligatorios?.includes(k) && !sp[k] && <option value="">Elegí…</option>}
                {(opciones[k] ?? []).map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </label>)}
        <button className="btn-primario">Ver reporte</button>
        <Link href={`/reportes/${r.id}`} className="self-center text-sm text-marca-700 hover:underline">Limpiar filtros</Link>
        {r.filtros.includes("periodo") && <span className="flex w-full flex-wrap gap-3 text-sm">{periodosRapidos().map((x) => <Link key={x.nombre} className="text-marca-700 hover:underline" href={conPeriodo(x.desde, x.hasta)}>{x.nombre}</Link>)}</span>}
      </form>

      {falta.length > 0 && <Aviso tipo="info">Elegí {falta.map((k) => NOMBRES_FILTRO[k].toLowerCase()).join(" y ")} para ver el reporte.</Aviso>}
      {res && (
        <>
          <p className="mb-2 text-sm text-gray-600">
            {r.filtros.includes("periodo") ? `Del ${fecha(p.desde)} al ${fecha(p.hasta)} · ` : ""}{res.filas.length} fila(s)
            {res.filas.length > MAX_PANTALLA && ` · en pantalla se muestran las primeras ${MAX_PANTALLA}; la descarga incluye todas`}
          </p>
          <section className="tarjeta overflow-x-auto">
            {res.filas.length === 0 ? <Vacio>Sin datos para los filtros elegidos.</Vacio> : (
              <table className="tabla">
                <thead><tr>{res.columnas.map((c) => <th key={c.titulo} className={esNumerica(c) ? "text-right" : ""}>{c.titulo}</th>)}</tr></thead>
                <tbody>{res.filas.slice(0, MAX_PANTALLA).map((fila, i) => <tr key={i}>{fila.map((v, j) => <td key={j} className={`${esNumerica(res.columnas[j]) ? "whitespace-nowrap text-right tabular-nums" : ""} ${typeof v === "number" && v < 0 && res.columnas[j].tipo === "pesos" ? "text-red-700" : ""}`}>{textoCelda(v, res.columnas[j])}</td>)}</tr>)}</tbody>
                {res.totales && <tfoot><tr className="border-t-2 font-semibold">{res.totales.map((v, j) => <td key={j} className={esNumerica(res.columnas[j]) ? "whitespace-nowrap text-right tabular-nums" : ""}>{v === null ? "" : textoCelda(v, res.columnas[j])}</td>)}</tr></tfoot>}
              </table>
            )}
          </section>
          {res.notas?.map((nota) => <p key={nota} className="mt-2 text-xs text-gray-500">{nota}</p>)}
        </>
      )}
    </>
  );
}

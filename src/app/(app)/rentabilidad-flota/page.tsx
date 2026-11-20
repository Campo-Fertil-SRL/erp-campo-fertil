import Link from "next/link";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado } from "@/components/ui";
import { COLOR_COSTOS, COLOR_INGRESOS, GraficoBarras, GraficoLineas, GraficoResultado } from "@/components/Graficos";
import { textoCelda, esNumerica } from "@/lib/reportes/celdas";
import { LINEAS_RF, SECCIONES } from "@/lib/rentabilidadFlota/calculos";
import { estadoPorNivel } from "@/lib/rentabilidadFlota/agregados";
import { datosConsulta, ETIQUETA_TIPO, etiquetaMes, leerConsulta, paramsConsulta, type Vista } from "@/lib/rentabilidadFlota/consulta";
import { tablaComparativo, tablaEstado, tablaEvolucion, tablaViajes, TITULO_VISTA } from "@/lib/rentabilidadFlota/tablas";
import { TablaReporte } from "../reportes/[id]/TablaReporte";
import { FilaRF } from "./FilaRF";
import { PlegablesRF, SeccionRF } from "./Plegables";

export const metadata = { title: "Rentabilidad de flota" };

const NIVELES = [["camion", "Por tractor"], ["acoplado", "Por acoplado"], ["conjunto", "Por conjunto (tractor + acoplado)"], ["flota", "Flota completa"]] as const;
const CLAVE_LINEA = new Map<string, string>([...LINEAS_RF.map(([k, , n]) => [n, k] as [string, string]), [SECCIONES.G, "generales"]]);

export default async function RentabilidadFlota({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requerirPermisoPagina("rentabilidad_flota.ver");
  const c = await leerConsulta(await searchParams);
  const d = await datosConsulta(c);
  const [choferes, clientes, zonas, campanias] = await Promise.all([
    prisma.chofer.findMany({ orderBy: { numero: "asc" }, select: { id: true, numero: true, apellido: true, nombre: true } }),
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.zona.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.campania.findMany({ where: { fechaInicio: { not: null } }, orderBy: { fechaInicio: "desc" }, select: { id: true, nombre: true } }),
  ]);
  const qs = paramsConsulta(c);
  const link = (cambios: Record<string, string | null>) => `/rentabilidad-flota?${paramsConsulta(c, cambios)}`;
  // Filas elegibles del nivel (para el estado y la evolución de un equipo o conjunto)
  const filasNivel = c.nivel === "flota" ? [] : estadoPorNivel(d.meses, c.nivel, d.cat, {}).filas.map((x) => x.clave);
  const deCategoria = d.equipos.filter((e) => (c.nivel === "camion" ? e.categoria === "CAMION" : c.nivel === "acoplado" ? e.categoria === "ACOPLADO" : false) && e.activo).map((e) => String(e.id));
  const opcionesFila = [...new Set([...filasNivel, ...deCategoria])].map((k) => ({ clave: k, nombre: d.nombreFila(k) })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const noDevengados = d.meses.reduce((a, m) => a + m.noDevengados, 0);
  const cerrados = d.meses.filter((m) => m.cerrado).map((m) => etiquetaMes(m.mes));
  const camiones = d.equipos.filter((e) => e.categoria === "CAMION"), acoplados = d.equipos.filter((e) => e.categoria === "ACOPLADO");
  const sel = "input w-full";

  return (
    <>
      <Encabezado titulo="Rentabilidad de flota" subtitulo={`${TITULO_VISTA[c.vista]} · ${etiquetaMes(c.desde)} a ${etiquetaMes(c.hasta)}`} volver="/rentabilidad">
        {tienePermiso(u, "rentabilidad_flota.exportar") && <a className="btn-secundario" href={`/api/rentabilidad-flota/exportar?formato=xlsx&${qs}`}>Excel</a>}
        {tienePermiso(u, "rentabilidad_flota.exportar") && <a className="btn-secundario" target="_blank" href={`/api/rentabilidad-flota/exportar?formato=pdf&${qs}`}>PDF</a>}
        <Link className="btn-secundario" href="/rentabilidad-flota/datos">Datos y cierres</Link>
      </Encabezado>

      <nav className="mb-3 flex flex-wrap gap-2">
        {(Object.keys(TITULO_VISTA) as Vista[]).map((v) => <Link key={v} href={link({ vista: v })} className={c.vista === v ? "btn-primario" : "btn-secundario"}>{TITULO_VISTA[v]}</Link>)}
      </nav>

      <form className="tarjeta mb-4 grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <input type="hidden" name="vista" value={c.vista} />
        <label className="block lg:col-span-2"><span className="etiqueta">Nivel</span>
          <select name="nivel" defaultValue={c.nivel} className={sel}>{NIVELES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        </label>
        {(c.vista === "estado" || c.vista === "evolucion") && c.nivel !== "flota" && (
          <label className="block lg:col-span-2"><span className="etiqueta">{c.nivel === "conjunto" ? "Conjunto" : c.nivel === "acoplado" ? "Acoplado" : "Tractor"}</span>
            <select name="fila" defaultValue={c.fila ?? ""} className={sel}><option value="">Toda la flota</option>{opcionesFila.map((o) => <option key={o.clave} value={o.clave}>{o.nombre}</option>)}</select>
          </label>
        )}
        <label className="block"><span className="etiqueta">Desde</span><input type="month" name="desde" defaultValue={c.desde} className={sel} /></label>
        <label className="block"><span className="etiqueta">Hasta</span><input type="month" name="hasta" defaultValue={c.hasta} className={sel} /></label>
        <label className="block"><span className="etiqueta">Campaña (fija el período)</span>
          <select name="campania" defaultValue={c.campania ?? ""} className={sel}><option value="">—</option>{campanias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
        </label>
        {(c.vista === "viajes" || c.vista === "comparativo") && <>
          <label className="block"><span className="etiqueta">Tractor</span><select name="camion" defaultValue={c.f.camionId ?? ""} className={sel}><option value="">Todos</option>{camiones.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
          <label className="block"><span className="etiqueta">Acoplado</span><select name="acoplado" defaultValue={c.f.acopladoId ?? ""} className={sel}><option value="">Todos</option>{acoplados.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></label>
        </>}
        <label className="block"><span className="etiqueta">Chofer</span><select name="chofer" defaultValue={c.f.choferId ?? ""} className={sel}><option value="">Todos</option>{choferes.map((x) => <option key={x.id} value={x.id}>{x.numero} - {x.apellido}, {x.nombre}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Cliente</span><select name="cliente" defaultValue={c.f.clienteId ?? ""} className={sel}><option value="">Todos</option>{clientes.map((x) => <option key={x.id} value={x.id}>{x.razonSocial}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Tipo de viaje</span><select name="tipo" defaultValue={c.f.tipoViaje ?? ""} className={sel}><option value="">Todos</option>{Object.entries(ETIQUETA_TIPO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="block"><span className="etiqueta">Zona (del destino)</span><select name="zona" defaultValue={c.f.zonaId ?? ""} className={sel}><option value="">Todas</option>{zonas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        <div className="flex items-end gap-2"><button className="btn-primario">Ver</button><Link className="btn-secundario" href={`/rentabilidad-flota?vista=${c.vista}`}>Limpiar</Link></div>
      </form>

      {(noDevengados > 0 || cerrados.length > 0) && (
        <div className="mb-3 space-y-1 text-sm">
          {noDevengados > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">{noDevengados} viaje(s) del período sin finalizar no entran (todavía no se devengaron). <Link className="underline" href="/viajes">Ver viajes</Link></p>}
          {cerrados.length > 0 && <p className="rounded-md border border-marca-200 bg-marca-50 px-3 py-2 text-marca-900">Meses cerrados (se muestran con la foto del cierre más sus ajustes): {cerrados.join(", ")}.</p>}
        </div>
      )}

      {c.vista === "estado" && <VistaEstado />}
      {c.vista === "comparativo" && <VistaComparativo />}
      {c.vista === "viajes" && <VistaViajes />}
      {c.vista === "evolucion" && <VistaEvolucion />}
    </>
  );

  function VistaEstado() {
    const t = tablaEstado(c, d);
    const meses = d.meses.map((m) => m.mes);
    const titulo = c.nivel === "flota" || !c.fila ? "Toda la flota" : d.nombreFila(c.fila);
    const ncol = t.columnas.length;
    const fila = (f: (typeof t.filas)[number], i: number) => {
      const etiqueta = String(f[0]);
      const clave = CLAVE_LINEA.get(etiqueta.trim());
      const destacada = /^[A-D]\. |^RESULTADO|^INDICADORES|después de generales/.test(etiqueta);
      const total = /^Total /.test(etiqueta);
      const celdas = f.map((v, j) => j === 0
        ? <td key={j} className={`sticky left-0 z-10 whitespace-pre bg-white ${destacada ? "font-semibold text-marca-900" : total ? "font-medium" : "text-gray-700"}`}>{etiqueta}</td>
        : <td key={j} data-mes={j <= meses.length ? meses[j - 1] : "total"} className={`whitespace-nowrap text-right tabular-nums ${typeof v === "number" && v < 0 ? "text-red-700" : ""} ${destacada || total ? "font-semibold" : ""}`}>{v === null ? "" : textoCelda(v, esNumerica(t.columnas[j]) ? t.columnas[j] : { titulo: "" })}</td>);
      return clave ? <FilaRF key={i} qs={qs} linea={clave} nombre={etiqueta.trim()}>{celdas}</FilaRF> : <tr key={i} className={destacada ? "border-t-2 border-marca-200" : total ? "bg-gray-50" : ""}>{celdas}</tr>;
    };
    // FB-243: cada concepto (A–D) se contrae para ver solo su total; el resto (resultado, indicadores) va aparte
    const bloques: React.ReactNode[] = [];
    const secciones: string[] = [];
    for (let i = 0; i < t.filas.length; i++) {
      const et = String(t.filas[i][0]);
      if (/^[A-D]\. /.test(et)) {
        let j = i + 1;
        while (j < t.filas.length && !/^Total /.test(String(t.filas[j][0]))) j++;
        const id = et.slice(0, 1);
        secciones.push(id);
        bloques.push(<SeccionRF key={i} id={id} etiqueta={et} columnas={ncol} total={j < t.filas.length ? fila(t.filas[j], j) : null}>{t.filas.slice(i + 1, j).map((f, k) => fila(f, i + 1 + k))}</SeccionRF>);
        i = j;
      } else bloques.push(<tbody key={i}>{fila(t.filas[i], i)}</tbody>);
    }
    // FB-243: gráficos (ingresos y costos por mes, resultado por mes, en qué se va la plata y de dónde viene)
    const fila_ = (re: RegExp) => t.filas.find((f) => re.test(String(f[0])));
    const valoresMes = (f: (typeof t.filas)[number] | undefined) => meses.map((_, j) => (typeof f?.[j + 1] === "number" ? (f[j + 1] as number) : 0));
    const ing = valoresMes(fila_(/^Total ingresos/));
    const costos = meses.map((_, j) => [/^Total costos variables/, /^Total costos fijos/, /^Total depreciación/].reduce((a, re) => a + valoresMes(fila_(re))[j], 0));
    const ebit = valoresMes(fila_(/^RESULTADO OPERATIVO/));
    const composicion = (sec: RegExp) => {
      const i = t.filas.findIndex((f) => sec.test(String(f[0])));
      const r: { nombre: string; valor: number }[] = [];
      for (let j = i + 1; i >= 0 && j < t.filas.length && !/^Total /.test(String(t.filas[j][0])); j++) { const v = t.filas[j][ncol - 1]; if (typeof v === "number") r.push({ nombre: String(t.filas[j][0]).trim(), valor: v }); }
      return r;
    };
    const etMeses = meses.map(etiquetaMes);
    return (
      <>
        <h2 className="mb-2 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">{titulo}</h2>
        {meses.length > 0 && (
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <div className="tarjeta p-4"><GraficoLineas titulo="Ingresos y costos por mes" meses={etMeses} series={[{ nombre: "Ingresos", color: COLOR_INGRESOS, valores: ing }, { nombre: "Costos (variables + fijos + depreciación)", color: COLOR_COSTOS, valores: costos }]} /></div>
            <div className="tarjeta p-4"><GraficoResultado titulo="Resultado operativo (EBIT) por mes" meses={etMeses} valores={ebit} /></div>
            <div className="tarjeta p-4"><GraficoBarras titulo="De dónde vienen los ingresos (todo el período)" items={composicion(/^A\. /)} color={COLOR_INGRESOS} /></div>
            <div className="tarjeta p-4"><GraficoBarras titulo="En qué se van los costos (todo el período)" items={[...composicion(/^B\. /), ...composicion(/^C\. /), ...composicion(/^D\. /)]} /></div>
          </div>
        )}
        <PlegablesRF secciones={secciones}>
          <div className="tarjeta mb-3 overflow-x-auto p-0">
            <table className="tabla">
              <thead><tr>{t.columnas.map((col, j) => <th key={j} className={`${j === 0 ? "sticky left-0 z-10 bg-white" : "text-right"}`}>{col.titulo}</th>)}</tr></thead>
              {bloques}
            </table>
          </div>
        </PlegablesRF>
        <p className="mb-6 text-xs text-gray-500">Tocá el título de un concepto para contraerlo y ver solo su total. Tocá el importe de un mes para ver cada movimiento que lo compone (o el nombre del renglón: todo el período). {t.notas?.join(" ")}</p>
      </>
    );
  }

  function VistaComparativo() {
    const t = tablaComparativo(c, d);
    const nivel = c.nivel === "flota" ? "camion" : c.nivel;
    return (
      <>
        <div className="tarjeta mb-3 max-h-[75vh] overflow-auto p-0">
          <table className="tabla">
            <thead className="sticky top-0 z-10"><tr>{t.columnas.map((col, j) => <th key={j} className={`!bg-marca-50 ${j ? "text-right" : ""}`}>{col.titulo}</th>)}</tr></thead>
            <tbody>
              {t.filas.map((f, i) => (
                <tr key={i}>
                  {f.map((v, j) => j === 0
                    ? <td key={j} className="whitespace-nowrap"><Link className="text-marca-700 hover:underline" href={link({ vista: "estado", nivel, fila: t.claves[i] })}>{String(v)}</Link></td>
                    : <td key={j} className={`whitespace-nowrap text-right tabular-nums ${j === 5 && typeof v === "number" && v < 0 ? "font-semibold text-red-700" : j === 5 ? "font-semibold" : ""}`}>{textoCelda(v, t.columnas[j])}</td>)}
                </tr>
              ))}
            </tbody>
            {t.totales && <tfoot><tr className="border-t-2 font-semibold">{t.totales.map((v, j) => <td key={j} className={j ? "whitespace-nowrap text-right" : ""}>{v === null ? "" : textoCelda(v, t.columnas[j])}</td>)}</tr></tfoot>}
          </table>
        </div>
        <p className="mb-6 text-xs text-gray-500">{t.notas?.join(" ")} Tocá un equipo para ver su estado de resultados mes a mes.</p>
      </>
    );
  }

  function VistaViajes() {
    const t = tablaViajes(c, d);
    return (
      <>
        {t.alertas > 0 && <p className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t.alertas} viaje(s) no rentables en el período (ver la columna Observación).</p>}
        <div className="tarjeta mb-3 p-0"><TablaReporte columnas={t.columnas} filas={t.filas} totales={t.totales} /></div>
        <p className="mb-6 text-xs text-gray-500">{t.notas?.join(" ")}</p>
      </>
    );
  }

  function VistaEvolucion() {
    const t = tablaEvolucion(c, d);
    const meses = t.serie.map((s) => etiquetaMes(s.mes));
    return (
      <>
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <div className="tarjeta p-4"><GraficoLineas titulo="Ingresos y costos" meses={meses} series={[{ nombre: "Ingresos", color: "#42650f", valores: t.serie.map((s) => s.ingresos) }, { nombre: "Costos", color: "#ff6600", valores: t.serie.map((s) => s.costos) }]} /></div>
          <div className="tarjeta p-4"><GraficoResultado titulo="Resultado operativo (EBIT)" meses={meses} valores={t.serie.map((s) => s.ebit)} /></div>
        </div>
        <div className="tarjeta mb-6 p-0"><TablaReporte columnas={t.columnas} filas={t.filas} /></div>
      </>
    );
  }
}

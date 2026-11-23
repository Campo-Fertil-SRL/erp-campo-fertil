import Link from "next/link";
import { Decimal } from "decimal.js";
import { prisma } from "@/lib/db";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Aviso, Encabezado, Kpi, Vacio } from "@/components/ui";
import { FormRapido } from "@/components/FormRapido";
import { GraficoBarras, GraficoLineas, GraficoResultado, COLOR_COSTOS, COLOR_INGRESOS } from "@/components/Graficos";
import { CRITERIOS_REPARTO, GRUPOS_AGRO, LINEAS_AGRO, NOMBRE_LINEA, RUBROS_CICLO } from "@/lib/agro/estadoResultados";
import { ajustesPosteriores, comercializacion, ESTADOS_COMERCIALES, indicadores, val, type Grupo, type ResumenCierre } from "@/lib/agro/resultadoAgricola";
import { datosConsulta, leerConsulta, movimientosDe, paramsConsulta, partesDe, sumaDec, VISTAS, type Consulta, type DatosConsulta, type Vista } from "@/lib/agro/resultadoAgricolaConsulta";
import { enMonedaTxt, fecha, fechaHora, num, pesos } from "@/lib/formato";
import { leerFiltroRs, razonesSociales, rsEfectiva } from "@/lib/razonesSociales";
import { anularGastoCicloAccion, cerrarCampaniaAccion, guardarGastoCicloAccion, guardarTarifaAccion, reabrirCampaniaAccion } from "./acciones";
import { dinero, ND, neg, TablaEstado, TablaMovimientos, tns, txt } from "./vistas";

export const metadata = { title: "Estado de resultados agrícola" };
type SP = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * FB-262: estado de resultados agrícola (antes FB-084, por campo): ingresos, costos directos, costos indirectos y
 * resultado operativo por empresa, campo, campaña, cultivo y lote, con producción, comercialización, indicadores,
 * filtros, gráficos, exportación y cierre de campañas. Cada importe abre los movimientos que lo forman.
 */
export default async function ResultadoAgricola({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requerirPermisoPagina("campos.ver");
  const sp = await searchParams;
  // «Tipo de gasto» puede ser una línea o un grupo entero («g:B»)
  const tipo = uno(sp.linea);
  if (tipo?.startsWith("g:")) { sp.grupo = tipo.slice(2); sp.linea = undefined; }
  const rss = await razonesSociales();
  const rs = leerFiltroRs(uno(sp.rs), rss.lista);
  const c = await leerConsulta(sp, rs);
  const d = await datosConsulta(c);
  const m = c.moneda;
  const link = (cambios: Record<string, string | null>) => `/resultado-agricola?${paramsConsulta(c, cambios)}`;
  const faltaDolar = m === "USD" && d.empresa && d.empresa.resultado.usd === null;
  const puedeExportar = tienePermiso(u, "campos.exportar");
  const nSin = d.filas.filter((f) => f.campoId === null).length;

  return (
    <>
      <Encabezado titulo="Estado de resultados agrícola" subtitulo={`${c.ciclos.length > 1 ? `Campañas ${c.ciclos.join(", ")}` : `Campaña ${c.ciclos[0]}`} · resultado operativo (sin costos financieros) · hacé clic en un importe para ver de dónde sale`}>
        <Link href="/rendimientos" className="btn-secundario">Rendimientos</Link>
        {puedeExportar && c.vista !== "config" && <>
          <a href={`/api/resultado-agricola/exportar?${paramsConsulta(c, { formato: "xlsx" })}`} className="btn-secundario">⬇ Excel</a>
          <a href={`/api/resultado-agricola/exportar?${paramsConsulta(c, { formato: "pdf" })}`} target="_blank" className="btn-secundario">⬇ PDF</a>
        </>}
      </Encabezado>
      {uno(sp.ok) && <Aviso>{uno(sp.ok)}</Aviso>}
      {uno(sp.error) && <Aviso tipo="error">{uno(sp.error)}</Aviso>}

      <Filtros c={c} d={d} rss={rss.lista} rs={rs} />

      <nav className="mb-4 flex flex-wrap gap-1 border-b border-gray-200 pb-2 text-sm">
        {(Object.keys(VISTAS) as Vista[]).filter((v) => v !== "movimientos" || c.vista === "movimientos").map((v) => (
          <Link key={v} href={link({ vista: v, ...(v === "movimientos" ? {} : { linea: null, siembra: null }) })} className={`rounded-md px-3 py-1.5 ${v === c.vista ? "bg-marca-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-marca-50"}`}>
            {VISTAS[v]}{v === "sinImputar" && nSin > 0 && <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-xs text-white">{nSin}</span>}
          </Link>
        ))}
      </nav>

      {faltaDolar && <Aviso tipo="info">Faltan cotizaciones del dólar para algunos movimientos: esos importes se muestran como «no disponible». Cargalas en <Link className="underline" href="/cotizaciones">Cotizaciones</Link>.</Aviso>}
      <Cierres d={d} c={c} />
      {d.avisos.length > 0 && c.vista !== "config" && (
        <details className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <summary className="cursor-pointer font-medium">Datos que faltan o hay que revisar ({d.avisos.length})</summary>
          <ul className="mt-2 list-disc pl-5">{d.avisos.slice(0, 80).map((a) => <li key={a}>{a}</li>)}</ul>
        </details>
      )}

      {c.vista === "config" ? <Config c={c} d={d} puede={tienePermiso(u, "gastos_agricolas.crear")} anular={tienePermiso(u, "gastos_agricolas.anular")} editar={tienePermiso(u, "gastos_agricolas.editar")} cerrar={tienePermiso(u, "resultado_agricola.configurar")} rss={rss} />
        : !d.empresa ? <Vacio>No hay movimientos ni producción con estos filtros.</Vacio>
        : c.vista === "movimientos" ? <Movimientos c={c} d={d} />
        : c.vista === "sinImputar" ? <SinImputar c={c} d={d} />
        : c.vista === "produccion" ? <VistaProduccion c={c} d={d} />
        : c.vista === "comercializacion" ? <VistaComercializacion c={c} d={d} />
        : c.vista === "lote" ? <VistaLotes c={c} d={d} />
        : <VistaEstado c={c} d={d} />}
    </>
  );
}

function Filtros({ c, d, rss, rs }: { c: Consulta; d: DatosConsulta; rss: { id: number; nombre: string }[]; rs: number | null }) {
  const sel = "input w-auto py-1 text-sm";
  return (
    <form className="tarjeta mb-3 flex flex-wrap items-end gap-3 p-3 text-sm">
      <input type="hidden" name="vista" value={c.vista === "movimientos" ? "consolidado" : c.vista} />
      <fieldset className="flex flex-col"><legend className="text-xs text-gray-500">Campañas (período)</legend>
        <div className="flex flex-wrap gap-2 py-1">{c.todosCiclos.map((x) => <label key={x} className="flex items-center gap-1"><input type="checkbox" name="ciclo" value={x} defaultChecked={c.ciclos.includes(x)} />{x}</label>)}</div>
      </fieldset>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Campo</span><select name="campo" defaultValue={c.campoId ?? ""} className={sel}><option value="">Todos</option>{d.opciones.campos.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Cultivo</span><select name="cultivo" defaultValue={c.cultivo ?? ""} className={sel}><option value="">Todos</option>{d.opciones.cultivos.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Lote</span><select name="lote" defaultValue={c.loteId ?? ""} className={sel}><option value="">Todos</option>{d.opciones.lotes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Tipo de gasto</span>
        <select name="linea" defaultValue={c.linea ?? (c.grupo ? `g:${c.grupo}` : "")} className={sel}>
          <option value="">Todos</option>
          {Object.entries(GRUPOS_AGRO).map(([g, n]) => <optgroup key={g} label={`${g}. ${n}`}><option value={`g:${g}`}>Todo: {n.toLowerCase()}</option>{LINEAS_AGRO.filter(([, , x]) => x === g).map(([k, nombre]) => <option key={k} value={k}>{nombre}</option>)}</optgroup>)}
        </select>
      </label>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Comercialización</span><select name="estado" defaultValue={c.estadoCom ?? ""} className={sel}><option value="">Todo</option>{Object.entries(ESTADOS_COMERCIALES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label className="flex flex-col"><span className="text-xs text-gray-500">Moneda</span><select name="moneda" defaultValue={c.moneda} className={sel}><option value="ARS">$ Pesos</option><option value="USD">US$ Dólares</option></select></label>
      {rss.length > 1 && <label className="flex flex-col"><span className="text-xs text-gray-500">Razón social</span><select name="rs" defaultValue={rs ?? ""} className={sel}><option value="">Todas</option>{rss.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
      <button className="btn-primario py-1.5">Aplicar</button>
      <Link href={`/resultado-agricola?vista=${c.vista === "movimientos" ? "consolidado" : c.vista}`} className="py-1.5 text-xs text-gray-500 hover:underline">Limpiar</Link>
    </form>
  );
}

/** Campañas cerradas: lo que cambió después del cierre, a la vista. */
function Cierres({ d, c }: { d: DatosConsulta; c: Consulta }) {
  if (!d.cierres.length) return null;
  return (
    <div className="mb-4 space-y-2">
      {d.cierres.map((x) => {
        const a = ajustesPosteriores(x.resumen as unknown as ResumenCierre, empresaDelCiclo(d, x.ciclo));
        return (
          <div key={x.id} className={`rounded-md border px-3 py-2 text-sm ${!a.diferencia.isZero() ? "border-amber-300 bg-amber-50 text-amber-900" : "border-gray-200 bg-gray-50 text-gray-700"}`}>
            🔒 Campaña <b>{x.ciclo}</b> cerrada el {fechaHora(x.fecha)}{x.observaciones ? ` (${x.observaciones})` : ""}.
            {a.diferencia.isZero() && !a.difs.length ? " Sin cambios desde el cierre." : <> Resultado al cierre {enMonedaTxt(a.resultadoAlCierre.toDecimalPlaces(0).toString(), "ARS")} · hoy {enMonedaTxt(a.resultadoActual.toDecimalPlaces(0).toString(), "ARS")} · <b>ajustes posteriores al cierre: {enMonedaTxt(a.diferencia.toDecimalPlaces(0).toString(), "ARS")}</b>
              <span className="block text-xs">{a.difs.map((y) => `${NOMBRE_LINEA[y.linea]}: ${y.diferencia.gt(0) ? "+" : ""}${num(y.diferencia.toDecimalPlaces(0).toString())}`).join(" · ")}</span></>}
            {c.campoId || c.cultivo || c.loteId || c.rs ? <span className="block text-xs">(La comparación con el cierre es de la empresa entera, sin filtros.)</span> : null}
          </div>
        );
      })}
    </div>
  );
}
/** El cierre se compara con la empresa entera de esa campaña (sin filtros de campo / cultivo / lote). */
function empresaDelCiclo(d: DatosConsulta, ciclo: string): Grupo {
  const filas = d.todasLasFilas.filter((f) => f.ciclo === ciclo);
  const lineas = Object.fromEntries(LINEAS_AGRO.map(([k]) => [k, { ars: sumaDec(filas.filter((f) => f.linea === k).map((f) => f.ars)), usd: null }]));
  const res = sumaDec(filas.filter((f) => f.grupo === "A").map((f) => f.ars)).sub(sumaDec(filas.filter((f) => f.grupo !== "A").map((f) => f.ars)));
  return { lineas, resultado: { ars: res, usd: null } } as unknown as Grupo;
}

function Kpis({ g, c }: { g: Grupo; c: Consulta }) {
  const m = c.moneda, ind = indicadores(g, m);
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
      <Kpi titulo="A. Ingresos" valor={txt(g.ingresos, m)} detalle={`${num(g.ha.toString())} ha · ${num(g.tn.toDecimalPlaces(1).toString())} t`} />
      <Kpi titulo="B. Costos directos" valor={txt(g.directos, m)} />
      <Kpi titulo="C. Costos indirectos" valor={txt(g.indirectos, m)} />
      <Kpi titulo="Resultado operativo" valor={<span className={neg(g.resultado, m)}>{txt(g.resultado, m)}</span>} detalle={ind.margen === null ? undefined : `Margen ${num(ind.margen.toDecimalPlaces(1).toString())} %`} />
      <Kpi titulo="Resultado por ha" valor={<span className={neg(ind.resultadoHa, m)}>{dinero(ind.resultadoHa, m)}</span>} detalle={ind.rendimiento ? `Rinde ${num(ind.rendimiento.toDecimalPlaces(2).toString())} t/ha` : undefined} />
    </div>
  );
}

function VistaEstado({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const m = c.moneda, e = d.empresa!;
  const n0 = (v: Decimal | null) => (v === null ? 0 : v.toNumber());
  const unidad = m === "USD" ? "usd" : "pesos";
  const gs = d.grupos.filter((g) => g.campoId !== null && g.nombre !== "Sin cultivo");
  return (
    <>
      <Kpis g={e} c={c} />
      <TablaEstado grupos={c.vista === "consolidado" ? [e] : d.grupos} total={e} c={c} dim={d.dim} />
      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        {c.vista === "consolidado" && <>
          <div className="tarjeta p-4"><GraficoBarras titulo="Composición de los costos" unidad={unidad} items={LINEAS_AGRO.filter(([, , g]) => g !== "A").map(([k, n]) => ({ nombre: n, valor: n0(val(e.lineas[k], m)) }))} /></div>
          <div className="tarjeta p-4"><GraficoBarras titulo="Producción vs. comercializada (t)" unidad="t" porcentaje={false} color={COLOR_INGRESOS} items={[{ nombre: "Producida", valor: e.tn.toNumber() }, ...(Object.keys(ESTADOS_COMERCIALES) as (keyof typeof ESTADOS_COMERCIALES)[]).map((k) => ({ nombre: ESTADOS_COMERCIALES[k], valor: e.partes[k].tn.toNumber() }))]} /></div>
        </>}
        {c.vista === "ciclo" && gs.length > 0 && <>
          <GraficoResultado titulo="Evolución del resultado por campaña" unidad={unidad} meses={gs.map((g) => g.nombre)} valores={gs.map((g) => n0(val(g.resultado, m)))} />
          <GraficoLineas titulo="Ingreso y costo por ha, por campaña" unidad={unidad} meses={gs.map((g) => g.nombre)} series={[{ nombre: "Ingreso por ha", color: COLOR_INGRESOS, valores: gs.map((g) => n0(indicadores(g, m).ingresoHa)) }, { nombre: "Costo por ha", color: COLOR_COSTOS, valores: gs.map((g) => n0(indicadores(g, m).costoHa)) }]} />
          <div className="tarjeta p-4"><GraficoBarras titulo="Rendimiento por campaña (t/ha)" unidad="t/ha" porcentaje={false} color={COLOR_INGRESOS} items={gs.map((g) => ({ nombre: g.nombre, valor: n0(indicadores(g, m).rendimiento) }))} /></div>
        </>}
        {(c.vista === "campo" || c.vista === "cultivo") && gs.length > 0 && <>
          <GraficoResultado titulo={`Rentabilidad por ${c.vista} (resultado por ha)`} unidad={unidad} meses={gs.map((g) => g.nombre)} valores={gs.map((g) => n0(indicadores(g, m).resultadoHa))} />
          <div className="tarjeta p-4"><GraficoBarras titulo={`Costo por ha, por ${c.vista}`} unidad={unidad} porcentaje={false} items={gs.map((g) => ({ nombre: g.nombre, valor: n0(indicadores(g, m).costoHa) }))} /></div>
          <div className="tarjeta p-4"><GraficoBarras titulo={`Rendimiento por ${c.vista} (t/ha)`} unidad="t/ha" porcentaje={false} color={COLOR_INGRESOS} items={gs.map((g) => ({ nombre: g.nombre, valor: n0(indicadores(g, m).rendimiento) }))} /></div>
        </>}
      </div>
      <Notas />
    </>
  );
}

function Notas() {
  return (
    <div className="mb-6 space-y-1 text-xs text-gray-500">
      <p><b>Ingreso por granos</b>: valor de la producción. Lo que está en contratos con precio fijado, a ese precio; lo a fijar o sin contrato, a la cotización del cereal del día de la cosecha; las cosechas con precio a mano, a ese precio.</p>
      <p><b>Costos directos</b>: de cada cultivo y lote (insumos, labores, combustible, fletes de cosecha —camión propio a la tarifa del viaje—, servicios de planta y gastos que cobra el comprador). <b>Indirectos</b>: arrendamiento y gastos de la campaña (personal, luz, impuestos…), repartidos según el criterio de cada gasto.</p>
      <p>Por cultivo y por lote, lo que es del campo entero se reparte entre sus cultivos por ha sembradas (en Movimientos se ve el importe original y el reparto). Todo por fecha del movimiento (devengado): los pagos no cambian el resultado.</p>
    </div>
  );
}

function VistaLotes({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const m = c.moneda;
  return (
    <>
      <Kpis g={d.empresa!} c={c} />
      <div className="tarjeta mb-5 overflow-x-auto p-0">
        <table className="tabla text-sm">
          <thead><tr><th>Campo · lote</th><th>Cultivo · campaña</th><th className="text-right">Ha</th><th className="text-right">Producción</th><th className="text-right">Rinde (t/ha)</th><th className="text-right">Ingresos</th><th className="text-right">Directos</th><th className="text-right">Indirectos</th><th className="text-right">Resultado</th><th className="text-right">Resultado/ha</th><th className="text-right">Costo/t</th></tr></thead>
          <tbody>{d.grupos.map((g) => {
            const ind = indicadores(g, m);
            const mov = `/resultado-agricola?${paramsConsulta(c, { vista: "movimientos", ...(g.siembraId ? { siembra: String(g.siembraId) } : g.campoId ? { campo: String(g.campoId) } : { vista: "sinImputar" }) })}`;
            return (
              <tr key={g.clave}>
                <td><Link className="text-marca-700 hover:underline" href={mov}>{g.nombre}</Link></td>
                <td className="text-xs">{g.detalle}</td>
                <td className="text-right">{g.ha.gt(0) ? num(g.ha.toString()) : "—"}</td>
                <td className="text-right">{g.tn.gt(0) ? tns(g.tn) : ND}</td>
                <td className="text-right">{ind.rendimiento ? num(ind.rendimiento.toDecimalPlaces(2).toString()) : ND}</td>
                <td className="text-right tabular-nums">{txt(g.ingresos, m)}</td>
                <td className="text-right tabular-nums">{txt(g.directos, m)}</td>
                <td className="text-right tabular-nums">{txt(g.indirectos, m)}</td>
                <td className={`text-right font-medium tabular-nums ${neg(g.resultado, m)}`}>{txt(g.resultado, m)}</td>
                <td className={`text-right tabular-nums ${neg(ind.resultadoHa, m)}`}>{dinero(ind.resultadoHa, m)}</td>
                <td className="text-right tabular-nums">{dinero(ind.costoTn, m)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <Notas />
    </>
  );
}

function VistaProduccion({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const m = c.moneda, e = d.empresa!;
  const ind = indicadores(e, m);
  const lista = partesDe(d.produccion, c.estadoCom);
  const pendTn = e.partes.A_FIJAR.tn.add(e.partes.SIN_CONTRATO.tn);
  const pendValor = { ars: e.partes.A_FIJAR.valor.ars.add(e.partes.SIN_CONTRATO.valor.ars), usd: e.partes.A_FIJAR.valor.usd === null || e.partes.SIN_CONTRATO.valor.usd === null ? null : e.partes.A_FIJAR.valor.usd.add(e.partes.SIN_CONTRATO.valor.usd) };
  const sinCosecha = d.produccion.filter((p) => !p.siembra.cosechas.length);
  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <Kpi titulo="Producción" valor={e.tn.gt(0) ? tns(e.tn, 1) : ND} detalle={`${num(e.ha.toString())} ha sembradas`} />
        <Kpi titulo="Rendimiento" valor={ind.rendimiento ? `${num(ind.rendimiento.toDecimalPlaces(2).toString())} t/ha` : ND} />
        <Kpi titulo="Valor de la producción" valor={txt(e.valorProduccion, m)} detalle={ind.precioPromedio ? <>{dinero(ind.precioPromedio, m)} por t</> : undefined} />
        <Kpi titulo="Costo por ha" valor={dinero(ind.costoHa, m)} detalle={<>Por t: {dinero(ind.costoTn, m)}</>} />
        <Kpi titulo="No comercializado (a cotización)" valor={txt(pendValor, m)} detalle={`${num(pendTn.toDecimalPlaces(1).toString())} t sin precio fijado`} />
      </div>
      <div className="tarjeta overflow-x-auto p-0">
        <table className="tabla text-sm">
          <thead><tr><th>Campaña</th><th>Campo · lote</th><th>Cultivo</th><th className="text-right">Toneladas</th><th>Comercialización</th><th className="text-right">Precio $/t</th><th>De dónde sale el precio</th><th className="text-right">Valor</th></tr></thead>
          <tbody>{lista.map(({ p, x }, i) => (
            <tr key={i}>
              <td>{p.ciclo}</td>
              <td><Link className="text-marca-700 hover:underline" href={`/siembras/${p.siembra.siembraId}`}>{p.siembra.campo} · {p.siembra.lote}</Link></td>
              <td>{p.siembra.cultivo}</td>
              <td className="text-right tabular-nums">{num(x.tn.toDecimalPlaces(2).toString())}</td>
              <td className="text-xs">{ESTADOS_COMERCIALES[x.estado]}</td>
              <td className="text-right tabular-nums">{x.precioTn ? enMonedaTxt(x.precioTn.toDecimalPlaces(0).toString(), "ARS") : ND}</td>
              <td className="text-xs text-gray-600">{x.contratoId ? <Link className="hover:underline" href={`/planta/contratos/${x.contratoId}`}>{x.origenPrecio}</Link> : x.origenPrecio}</td>
              <td className="text-right tabular-nums">{x.estado === "SIN_PRECIO" ? ND : txt(x.valor, m)}</td>
            </tr>
          ))}</tbody>
          {lista.length > 0 && <tfoot><tr className="font-semibold"><td colSpan={3}>Total</td><td className="text-right">{num(sumaDec(lista.map((l) => l.x.tn)).toDecimalPlaces(2).toString())}</td><td colSpan={3} /><td className="text-right">{m === "ARS" ? enMonedaTxt(sumaDec(lista.map((l) => l.x.valor.ars)).toDecimalPlaces(0).toString(), "ARS") : ""}</td></tr></tfoot>}
        </table>
      </div>
      {!lista.length && <p className="mt-2 text-sm text-gray-500">Sin cosechas con estos filtros.</p>}
      {sinCosecha.length > 0 && <p className="mt-3 text-xs text-gray-500">Sin cosecha cargada: {sinCosecha.map((p) => `${p.siembra.campo} · ${p.siembra.lote} (${p.siembra.cultivo} ${p.ciclo})`).join(" · ")}.</p>}
    </>
  );
}

function VistaComercializacion({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const m = c.moneda;
  const ventas = partesDe(d.produccion, "VENDIDO");
  const filas = d.grupos.filter((g) => g.tn.gt(0) || !g.lineas.comercializacion.ars.isZero());
  return (
    <>
      <p className="mb-3 text-sm text-gray-600">Lo vendido es lo que quedó en contratos con precio fijado. El ingreso ya está en el estado de resultados (como valor de la producción): acá se ve aparte, sin sumarlo dos veces, cuánto se vendió, a qué precio y qué se fue en gastos.</p>
      <div className="tarjeta mb-5 overflow-x-auto p-0">
        <table className="tabla text-sm">
          <thead><tr><th>Cultivo</th><th className="text-right">Producidas (t)</th><th className="text-right">Vendidas (t)</th><th className="text-right">Precio ponderado</th><th className="text-right">Ingresos por ventas</th><th className="text-right" title="Lo vendido contra lo que valía a la cotización del día de cada cosecha">Vs. cotización de cosecha</th><th className="text-right">Gastos del comprador</th><th className="text-right">Fletes</th><th className="text-right">Acondicionamiento</th><th className="text-right">Neto de comercialización</th><th className="text-right">A fijar (t)</th><th className="text-right">Sin vender (t)</th><th className="text-right">Pendiente (a cotización)</th></tr></thead>
          <tbody>{filas.map((g) => {
            const x = comercializacion(g, d.produccion.filter((p) => (p.siembra.cultivo ?? "Sin cultivo") === g.clave), m);
            return (
              <tr key={g.clave}>
                <td className="font-medium">{g.nombre}</td>
                <td className="text-right">{num(x.tnProducidas.toDecimalPlaces(2).toString())}</td>
                <td className="text-right">{num(x.tnVendidas.toDecimalPlaces(2).toString())}</td>
                <td className="text-right">{dinero(x.precioPonderado, m)}</td>
                <td className="text-right tabular-nums">{txt(x.ingresosVenta, m)}</td>
                <td className={`text-right tabular-nums ${neg(x.diferenciaCotizacion, m)}`}>{x.diferenciaCotizacion === null ? ND : enMonedaTxt(x.diferenciaCotizacion.toDecimalPlaces(0).toString(), "ARS")}</td>
                <td className="text-right tabular-nums">{txt(x.gastosComprador, m)}</td>
                <td className="text-right tabular-nums">{txt(x.fletes, m)}</td>
                <td className="text-right tabular-nums">{txt(x.acondicionamiento, m)}</td>
                <td className={`text-right font-medium tabular-nums ${neg(x.neto, m)}`}>{txt(x.neto, m)}</td>
                <td className="text-right">{num(x.tnAFijar.toDecimalPlaces(2).toString())}</td>
                <td className="text-right">{num(x.tnSinContrato.toDecimalPlaces(2).toString())}</td>
                <td className="text-right tabular-nums">{txt(x.pendienteValor, m)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <h2 className="mb-2 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-900">Ventas (cosecha que entró en contratos con precio fijado)</h2>
      {!ventas.length ? <p className="text-sm text-gray-500">Todavía no hay producción vendida con precio fijado.</p> : (
        <div className="tarjeta overflow-x-auto p-0">
          <table className="tabla text-sm">
            <thead><tr><th>Contrato</th><th>Campaña</th><th>Campo · lote · cultivo</th><th className="text-right">Toneladas</th><th className="text-right">Precio $/t</th><th className="text-right">Cotización día de cosecha</th><th className="text-right">Ingreso</th></tr></thead>
            <tbody>{ventas.map(({ p, x }, i) => (
              <tr key={i}>
                <td><Link className="text-marca-700 hover:underline" href={`/planta/contratos/${x.contratoId}`}>{x.contrato}</Link></td>
                <td>{p.ciclo}</td>
                <td>{p.siembra.campo} · {p.siembra.lote} · {p.siembra.cultivo}</td>
                <td className="text-right">{num(x.tn.toDecimalPlaces(2).toString())}</td>
                <td className="text-right">{x.precioTn ? enMonedaTxt(x.precioTn.toDecimalPlaces(0).toString(), "ARS") : ND}</td>
                <td className="text-right">{x.cotizacion ? enMonedaTxt(x.cotizacion.toDecimalPlaces(0).toString(), "ARS") : ND}</td>
                <td className="text-right tabular-nums">{txt(x.valor, m)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Movimientos({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const filas = movimientosDe(d.filas, c);
  const s = c.siembraId ? d.produccion[0]?.siembra : null;
  const titulo = [c.linea ? NOMBRE_LINEA[c.linea] : c.grupo ? GRUPOS_AGRO[c.grupo] : "Todos los movimientos", c.cultivo, s ? `${s.campo} · lote ${s.lote}` : null, c.campoId ? d.opciones.campos.find(([v]) => v === String(c.campoId))?.[1] : null].filter(Boolean).join(" · ");
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-titulo text-lg font-semibold text-marca-900">{titulo}</h2>
        <Link className="text-sm text-marca-700 hover:underline" href={`/resultado-agricola?${paramsConsulta(c, { vista: "consolidado", linea: null, grupo: null, siembra: null })}`}>← Volver al estado</Link>
      </div>
      <TablaMovimientos filas={filas} m={c.moneda} />
    </>
  );
}

function SinImputar({ c, d }: { c: Consulta; d: DatosConsulta }) {
  const filas = movimientosDe(d.filas.filter((f) => f.campoId === null), c);
  return (
    <>
      <p className="mb-3 text-sm text-gray-600">Gastos que no quedaron imputados a ningún campo: gastos de la campaña «sin repartir» o con % manuales incompletos, gastos agrícolas sin repartir a las siembras, o gastos del comprador de contratos sin cosechas. Cuentan en el resultado de la empresa (no en el de cada campo). Para imputarlos, cambiá el reparto en <Link className="underline" href={`/resultado-agricola?${paramsConsulta(c, { vista: "config" })}`}>Configuración</Link> o en Gastos agrícolas.</p>
      <TablaMovimientos filas={filas} m={c.moneda} />
    </>
  );
}

async function Config({ c, d, puede, anular, editar, cerrar, rss }: { c: Consulta; d: DatosConsulta; puede: boolean; anular: boolean; editar: boolean; cerrar: boolean; rss: Awaited<ReturnType<typeof razonesSociales>> }) {
  const [campos, tipos, tarifas, cierres] = await Promise.all([
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }),
    prisma.tipoLabor.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.tarifaLaborHa.findMany({ include: { tipoLabor: true }, orderBy: [{ tipoLabor: { nombre: "asc" } }, { desde: "desc" }] }),
    prisma.cierreAgricola.findMany({ orderBy: { ciclo: "desc" } }),
  ]);
  const varias = rss.lista.length > 1;
  const nombreRs = (id: number | null) => rss.lista.find((x) => x.id === rsEfectiva(id, rss.predeterminada))?.nombre ?? "";
  const gastos = d.estados.flatMap((e) => e.gastosCiclo);
  const ciclo = c.ciclos[c.ciclos.length - 1];
  return (
    <>
      <section className="tarjeta mb-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Gastos e ingresos de la campaña</h2>
        <p className="mb-3 text-sm text-gray-600">Personal, luz, impuestos, seguros, administración y otros gastos que no son de un cultivo (también otros ingresos: servicios, cobro de seguros, compensaciones). <b>Con campo</b>: es de ese campo. <b>Sin campo</b>: se reparte con el criterio que elijas (ha sembradas, ha totales, cantidad de lotes, % manual) o queda sin imputar.</p>
        {puede && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarGastoCicloAccion} boton="Agregar" campos={[
              { nombre: "ciclo", etiqueta: "Campaña", tipo: "opcion", requerido: true, valor: ciclo, opciones: c.todosCiclos.map((x) => ({ valor: x, etiqueta: x })), ancho: "w-32" },
              { nombre: "fecha", etiqueta: "Fecha", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
              { nombre: "rubro", etiqueta: "Rubro", tipo: "opcion", requerido: true, opciones: Object.entries(RUBROS_CICLO).map(([v, e]) => ({ valor: v, etiqueta: e })), ancho: "w-56" },
              { nombre: "campoId", etiqueta: "Campo (vacío = repartir)", tipo: "opcion", opciones: campos.map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), ancho: "w-48" },
              { nombre: "criterio", etiqueta: "Sin campo: cómo repartir", tipo: "opcion", valor: "HA_SEMBRADAS", opciones: Object.entries(CRITERIOS_REPARTO).map(([v, e]) => ({ valor: v, etiqueta: e })), ancho: "w-56" },
              ...(varias ? [{ nombre: "razonSocialId", etiqueta: "Imputa a (razón social)", tipo: "opcion" as const, valor: String(c.rs ?? rss.predeterminada ?? ""), opciones: rss.lista.map((x) => ({ valor: String(x.id), etiqueta: x.nombre })), ancho: "w-52" }] : []),
              { nombre: "importe", etiqueta: "Importe ($)", tipo: "numero", requerido: true, ancho: "w-36" },
              { nombre: "descripcion", etiqueta: "Descripción", ancho: "w-56" },
            ]} />
          </div>
        )}
        {!gastos.length ? <p className="text-sm text-gray-500">Sin gastos de la campaña cargados en {c.ciclos.join(", ")}.</p> : (
          <div className="overflow-x-auto"><table className="tabla text-sm">
            <thead><tr><th>Campaña</th><th>Fecha</th><th>Rubro</th><th>Campo / reparto</th>{varias && <th>Imputa a</th>}<th>Descripción</th><th className="text-right">Importe</th><th></th></tr></thead>
            <tbody>{gastos.map((g) => (
              <tr key={g.id}>
                <td>{g.ciclo}</td><td>{fecha(g.fecha)}</td><td>{RUBROS_CICLO[g.rubro] ?? g.rubro}</td>
                <td>{g.campo?.nombre ?? <span className={g.criterio === "SIN_REPARTIR" ? "text-amber-700" : "text-gray-600"}>{CRITERIOS_REPARTO[g.criterio] ?? g.criterio}{g.criterio === "MANUAL" && g.repartoManual ? `: ${Object.entries(g.repartoManual as Record<string, number>).map(([k, v]) => `${campos.find((x) => x.id === Number(k))?.nombre ?? k} ${v} %`).join(", ")}` : ""}</span>}</td>
                {varias && <td>{nombreRs(g.razonSocialId)}</td>}
                <td>{g.descripcion}</td><td className="text-right">{pesos(g.importe)}</td>
                <td className="whitespace-nowrap text-right">
                  {editar && !g.campoId && <Link className="mr-3 text-xs text-marca-700 hover:underline" href={`/resultado-agricola/gasto/${g.id}`}>Reparto</Link>}
                  {anular && <form className="inline" action={anularGastoCicloAccion.bind(null, g.id)}><button className="text-xs text-red-700 hover:underline">Anular</button></form>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="tarjeta mb-5 p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Cierre de campañas</h2>
        <p className="mb-3 text-sm text-gray-600">Al cerrar una campaña se guarda el resultado de ese momento. Si después cambia algo (una labor o un gasto cargado tarde), se muestra como «ajuste posterior al cierre». Cerrada, no se cargan ni anulan gastos de la campaña acá; para hacerlo hay que reabrirla con un motivo (todo queda registrado en Auditoría).</p>
        <div className="overflow-x-auto"><table className="tabla text-sm">
          <thead><tr><th>Campaña</th><th>Estado</th><th>Resultado al cierre</th><th></th></tr></thead>
          <tbody>{c.todosCiclos.map((x) => {
            const k = cierres.find((y) => y.ciclo === x);
            const cerrada = !!k && !k.reabiertoEn;
            return (
              <tr key={x}>
                <td className="font-medium">{x}</td>
                <td className="text-xs">{cerrada ? `🔒 Cerrada el ${fechaHora(k!.fecha)}${k!.observaciones ? ` · ${k!.observaciones}` : ""}` : k?.reabiertoEn ? `Abierta (reabierta el ${fechaHora(k.reabiertoEn)}: ${k.motivoReapertura ?? ""})` : "Abierta"}</td>
                <td>{cerrada ? enMonedaTxt(new Decimal((k!.resumen as { resultado: string }).resultado).toDecimalPlaces(0).toString(), "ARS") : "—"}</td>
                <td className="text-right">{cerrar && (cerrada
                  ? <form action={reabrirCampaniaAccion.bind(null, x)} className="flex justify-end gap-2"><input name="motivo" required placeholder="Motivo de la reapertura" className="input w-56 py-1 text-xs" /><button className="btn-secundario py-1 text-xs">Reabrir</button></form>
                  : <form action={cerrarCampaniaAccion.bind(null, x)} className="flex justify-end gap-2"><input name="observaciones" placeholder="Observaciones (opcional)" className="input w-56 py-1 text-xs" /><button className="btn-secundario py-1 text-xs">Cerrar campaña</button></form>)}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </section>

      <section className="tarjeta p-4">
        <h2 className="mb-1 font-titulo text-lg font-semibold uppercase tracking-wide text-marca-900">Precio por ha de labores</h2>
        <p className="mb-3 text-sm text-gray-600">Fumigadores, fertilizadores, drones, siembra, cosecha, etc.: el precio rige desde la fecha que cargues hasta que cargues uno nuevo. Se usa en las labores de ese tipo que no tengan importe cargado.</p>
        {puede && (
          <div className="mb-3 rounded-md border border-dashed border-marca-300 p-3">
            <FormRapido accion={guardarTarifaAccion} boton="Guardar" campos={[
              { nombre: "tipoLaborId", etiqueta: "Tipo de labor", tipo: "opcion", requerido: true, opciones: tipos.map((t) => ({ valor: String(t.id), etiqueta: t.nombre })), ancho: "w-56" },
              { nombre: "desde", etiqueta: "Desde", tipo: "fecha", requerido: true, valor: new Date().toISOString().slice(0, 10), ancho: "w-40" },
              { nombre: "precioHa", etiqueta: "Precio por ha ($)", tipo: "numero", requerido: true, ancho: "w-40" },
            ]} />
          </div>
        )}
        {!tarifas.length ? <p className="text-sm text-gray-500">Sin precios cargados.</p> : (
          <div className="overflow-x-auto"><table className="tabla text-sm">
            <thead><tr><th>Tipo de labor</th><th>Desde</th><th className="text-right">Precio por ha</th></tr></thead>
            <tbody>{tarifas.map((t) => <tr key={t.id}><td>{t.tipoLabor.nombre}</td><td>{fecha(t.desde)}</td><td className="text-right">{pesos(t.precioHa)}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

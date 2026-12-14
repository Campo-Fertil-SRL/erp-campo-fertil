// FB-262: piezas de las vistas del estado de resultados agrícola (componentes de servidor).
import Link from "next/link";
import { Decimal } from "decimal.js";
import { enMonedaTxt, fecha, num } from "@/lib/formato";
import { GRUPOS_AGRO, LINEAS_AGRO, NOMBRE_LINEA, type GrupoAgro, type LineaAgro } from "@/lib/agro/estadoResultados";
import { claveDe, indicadores, NOMBRES_INDICADORES, val, type Dimension, type Fila, type Grupo, type Indicadores, type Moneda } from "@/lib/agro/resultadoAgricola";
import { Celda, DetalleGrupo, DetalleIndicador, DetalleLinea, DetalleResultado } from "./Detalle";
import { paramsConsulta, type Consulta } from "@/lib/agro/resultadoAgricolaConsulta";
import type { Importe } from "@/lib/agro/arrendamiento";

export const ND = <span className="text-xs text-gray-400" title="Falta un dato para calcularlo">no disponible</span>;
export const txt = (i: Importe | null, m: Moneda) => { if (!i) return "—"; const v = val(i, m); return v === null ? ND : v.isZero() ? "—" : enMonedaTxt(v.toDecimalPlaces(0).toString(), m); };
export const dinero = (v: Decimal | null, m: Moneda) => (v === null ? ND : enMonedaTxt(v.toDecimalPlaces(0).toString(), m));
export const tns = (v: Decimal | null, dec = 2) => (v === null ? ND : `${num(v.toDecimalPlaces(dec).toString())} t`);
export const neg = (i: Importe | Decimal | null, m: Moneda) => { const v = i === null ? null : i instanceof Decimal ? i : val(i, m); return v?.isNegative() ? "text-red-700" : ""; };

export function valorIndicador(ind: Indicadores, k: keyof Indicadores, tipo: (typeof NOMBRES_INDICADORES)[number][2], m: Moneda) {
  const v = ind[k];
  if (v === null) return ND;
  if (tipo === "dinero" || tipo === "dineroTn") return enMonedaTxt(v.toDecimalPlaces(0).toString(), m);
  if (tipo === "pct") return `${num(v.toDecimalPlaces(1).toString())} %`;
  if (tipo === "tnHa") return `${num(v.toDecimalPlaces(2).toString())} t/ha`;
  return `${num(v.toDecimalPlaces(2).toString())} t`;
}

/** Filtros de la URL para ver los movimientos de una columna. */
export function filtroColumna(g: Grupo, dim: string): Record<string, string | null> {
  if (dim === "campo") return g.campoId ? { campo: String(g.campoId) } : { vista: "sinImputar" };
  if (dim === "ciclo") return { ciclo: g.clave };
  if (dim === "cultivo") return { cultivo: g.clave };
  if (dim === "lote") return g.siembraId ? { siembra: String(g.siembraId) } : g.campoId ? { campo: String(g.campoId), ciclo: g.ciclo ?? null } : {};
  return {};
}

/**
 * Estado de resultados con una columna por grupo (campo, campaña, cultivo…) y el total: A. Ingresos, B. Costos
 * directos, C. Costos indirectos y resultado operativo; abajo, en un cuadro aparte, los indicadores (FB-278). Cada
 * importe abre sus movimientos.
 */
export function TablaEstado({ grupos, total, c, dim, filas }: { grupos: Grupo[]; total: Grupo | null; c: Consulta; dim: string; filas: Fila[] }) {
  const m = c.moneda;
  // FB-427: los movimientos de cada columna (para el detalle de cada importe)
  const porClave = new Map<string, Fila[]>();
  for (const f of filas) { const k = claveDe(dim as Dimension, f).clave; porClave.set(k, [...(porClave.get(k) ?? []), f]); }
  const cols: { g: Grupo; filtro: Record<string, string | null>; filas: Fila[] }[] = grupos.map((g) => ({ g, filtro: filtroColumna(g, dim), filas: grupos.length === 1 ? filas : porClave.get(g.clave) ?? [] }));
  if (total && grupos.length !== 1) cols.push({ g: { ...total, nombre: "Total", clave: "__total" }, filtro: {}, filas });
  const conDatos = (k: LineaAgro) => cols.some(({ g }) => !g.lineas[k].ars.isZero());
  const grupos3 = (Object.keys(GRUPOS_AGRO) as GrupoAgro[]).filter((x) => !c.grupo || x === c.grupo);
  const link = (filtro: Record<string, string | null>, linea: string | null, grupo: string | null) => `/resultado-agricola?${paramsConsulta(c, { vista: "movimientos", linea, grupo, ...filtro })}`;
  const sub = { A: "ingresos", B: "directos", C: "indirectos" } as const;
  const celda = "text-right tabular-nums whitespace-nowrap";
  return (
    <>
    <div className="tarjeta mb-5 overflow-x-auto p-0">
      <table className="tabla text-sm">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-white">Concepto</th>
            {cols.map(({ g }) => <th key={g.clave} className="text-right">{g.nombre}{g.detalle && <span className="block text-xs font-normal normal-case text-gray-500">{g.detalle}</span>}<span className="block text-xs font-normal normal-case text-gray-500">{g.ha.gt(0) ? `${num(g.ha.toString())} ha` : "sin siembras"}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {grupos3.map((gr) => (
            <FilasGrupo key={gr} gr={gr} lineas={LINEAS_AGRO.filter(([k, , x]) => x === gr && (c.linea ? k === c.linea : conDatos(k))).map(([k]) => k)} cols={cols} c={c} link={link} sub={sub[gr]} celda={celda} />
          ))}
          <tr className="border-t-2 border-marca-700 font-semibold">
            <td className="sticky left-0 z-10 bg-white">Resultado operativo (A − B − C)</td>
            {cols.map(({ g }) => <td key={g.clave} className={`${celda} ${neg(g.resultado, m)}`}><Celda etiqueta={txt(g.resultado, m)} titulo={`Resultado operativo · ${g.nombre}`}><DetalleResultado g={g} m={m} /></Celda></td>)}
          </tr>
        </tbody>
      </table>
    </div>
    <TablaIndicadores cols={cols.map(({ g }) => g)} m={m} />
    </>
  );
}

/** FB-278: indicadores (por ha, rendimiento, costo por t, precios, margen, punto de equilibrio, toneladas) en un cuadro aparte. */
export function TablaIndicadores({ cols, m }: { cols: Grupo[]; m: Moneda }) {
  const inds = cols.map((g) => indicadores(g, m));
  const celda = "text-right tabular-nums whitespace-nowrap";
  return (
    <section className="tarjeta mb-5 overflow-x-auto p-0">
      <h2 className="px-4 pt-3 font-titulo text-sm font-semibold uppercase tracking-wide text-marca-900">Indicadores</h2>
      <table className="tabla text-sm">
        <thead><tr><th className="sticky left-0 z-10 bg-white">Indicador</th>{cols.map((g) => <th key={g.clave} className="text-right">{g.nombre}{g.detalle && <span className="block text-xs font-normal normal-case text-gray-500">{g.detalle}</span>}</th>)}</tr></thead>
        <tbody>
          {NOMBRES_INDICADORES.map(([k, nombre, tipo]) => (
            <tr key={k}>
              <td className="sticky left-0 z-10 bg-white">{nombre}</td>
              {inds.map((ind, i) => <td key={cols[i].clave} className={`${celda} ${k === "resultadoHa" || k === "margen" ? neg(ind[k], m) : ""}`}>
                {/* FB-427: cómo se calcula, con los números de la columna */}
                <Celda etiqueta={valorIndicador(ind, k, tipo, m)} titulo={`${nombre} · ${cols[i].nombre}`}><DetalleIndicador g={cols[i]} k={k} ind={ind} m={m} /></Celda>
              </td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FilasGrupo({ gr, lineas, cols, c, link, sub, celda }: { gr: GrupoAgro; lineas: LineaAgro[]; cols: { g: Grupo; filtro: Record<string, string | null>; filas: Fila[] }[]; c: Consulta; link: (f: Record<string, string | null>, l: string | null, g: string | null) => string; sub: "ingresos" | "directos" | "indirectos"; celda: string }) {
  const m = c.moneda;
  return (
    <>
      <tr className="bg-gray-50"><td colSpan={cols.length + 1} className="sticky left-0 font-titulo text-xs font-semibold uppercase tracking-wide text-marca-900">{gr}. {GRUPOS_AGRO[gr]}</td></tr>
      {lineas.map((k) => (
        <tr key={k}>
          <td className="sticky left-0 z-10 whitespace-nowrap bg-white pl-5 text-gray-700">{NOMBRE_LINEA[k]}</td>
          {cols.map(({ g, filtro, filas }) => <td key={g.clave} className={celda}>{g.lineas[k].ars.isZero() ? "—" : <Celda etiqueta={txt(g.lineas[k], m)} titulo={`${NOMBRE_LINEA[k]} · ${g.nombre}`}><DetalleLinea filas={filas.filter((f) => f.linea === k)} m={m} verTodos={link(filtro, k, null)} /></Celda>}</td>)}
        </tr>
      ))}
      {!lineas.length && <tr><td className="sticky left-0 bg-white pl-5 text-xs text-gray-500">Sin movimientos</td>{cols.map(({ g }) => <td key={g.clave} />)}</tr>}
      <tr className="font-medium">
        <td className="sticky left-0 z-10 bg-white">Total {GRUPOS_AGRO[gr].toLowerCase()}</td>
        {cols.map(({ g, filtro }) => <td key={g.clave} className={celda}>{g[sub].ars.isZero() ? "—" : <Celda etiqueta={txt(g[sub], m)} titulo={`Total ${GRUPOS_AGRO[gr].toLowerCase()} · ${g.nombre}`}><DetalleGrupo g={g} gr={gr} m={m} /><p className="mt-2 text-xs"><Link className="text-marca-700 underline" href={link(filtro, null, gr)}>Ver todos los movimientos en una lista</Link></p></Celda>}</td>)}
      </tr>
    </>
  );
}

/** Lista de movimientos (con su imputación, el reparto si es una parte de un gasto, y el enlace al origen). */
export function TablaMovimientos({ filas, m, max = 1500 }: { filas: Fila[]; m: Moneda; max?: number }) {
  if (!filas.length) return <p className="text-sm text-gray-500">No hay movimientos con estos filtros.</p>;
  const total = filas.reduce((a, f) => a.add(f.ars), new Decimal(0));
  // FB-384: las toneladas, cuando hay ingresos por granos
  const conTn = filas.some((f) => f.tn);
  const totalTn = filas.reduce((a, f) => (f.tn ? a.add(f.tn) : a), new Decimal(0));
  return (
    <div className="tarjeta overflow-x-auto p-0">
      <table className="tabla text-sm">
        <thead><tr><th>Fecha</th><th>Campaña</th><th>Campo</th><th>Lote · cultivo</th><th>Concepto</th><th>Detalle</th><th>Reparto</th>{conTn && <th className="text-right">Toneladas</th>}<th className="text-right">Importe</th></tr></thead>
        <tbody>
          {filas.slice(0, max).map((f, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap">{f.fecha ? fecha(f.fecha) : "—"}</td>
              <td className="whitespace-nowrap">{f.ciclo}</td>
              <td>{f.campo}</td>
              <td className="text-xs">{f.lote ? `${f.lote} · ${f.cultivo ?? ""}` : f.cultivo ?? <span className="text-gray-500">Del campo</span>}</td>
              <td className="text-xs">{NOMBRE_LINEA[f.linea]}</td>
              <td>{f.href ? <Link className="text-marca-700 hover:underline" href={f.href}>{f.detalle}</Link> : f.detalle}</td>
              <td className="text-xs text-gray-600">{f.reparto ? <>{f.reparto}{f.original && <span className="block">Importe original: {enMonedaTxt(f.original.toString(), "ARS")}</span>}</> : "—"}</td>
              {conTn && <td className="text-right tabular-nums whitespace-nowrap">{f.tn ? f.tn.toDecimalPlaces(2).toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 }) : ""}</td>}
              <td className={`text-right tabular-nums whitespace-nowrap ${f.grupo === "A" ? "text-marca-800" : ""}`}>{txt(f, m)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="font-semibold"><td colSpan={7}>Total ({filas.length} movimiento{filas.length === 1 ? "" : "s"}{filas.length > max ? `, se muestran ${max}` : ""})</td>{conTn && <td className="text-right tabular-nums whitespace-nowrap">{totalTn.toDecimalPlaces(2).toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 })} t</td>}<td className="text-right tabular-nums">{m === "ARS" ? enMonedaTxt(total.toDecimalPlaces(0).toString(), "ARS") : txt({ ars: total, usd: filas.some((f) => f.usd === null) ? null : filas.reduce((a, f) => a.add(f.usd!), new Decimal(0)) }, m)}</td></tr></tfoot>
      </table>
    </div>
  );
}

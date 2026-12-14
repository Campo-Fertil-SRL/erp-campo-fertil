// FB-262: lectura de los filtros del estado de resultados agrícola (pantalla y exportación usan lo mismo) y armado de
// los datos de cada vista.
import { Decimal } from "decimal.js";
import { ciclosDisponibles } from "./arrendamiento";
import { cicloActual } from "./importarCampos";
import { GRUPOS_AGRO, LINEAS_AGRO, type GrupoAgro, type LineaAgro } from "./estadoResultados";
import { agrupar, cargarResultadoAgricola, ESTADOS_COMERCIALES, filtrar, imputarACultivos, type Dimension, type EstadoComercial, type Fila, type Grupo, type Moneda, type Produccion } from "./resultadoAgricola";

export const VISTAS = {
  consolidado: "Consolidado", campo: "Por campo", ciclo: "Por campaña", cultivo: "Por cultivo", lote: "Por lote",
  produccion: "Producción", comercializacion: "Comercialización", movimientos: "Movimientos", sinImputar: "Sin imputar", config: "Configuración y cierre",
} as const;
export type Vista = keyof typeof VISTAS;

export interface Consulta {
  vista: Vista; ciclos: string[]; todosCiclos: string[]; campoId: number | null; cultivo: string | null; loteId: number | null; siembraId: number | null;
  grupo: GrupoAgro | null; linea: LineaAgro | null; estadoCom: EstadoComercial | null; moneda: Moneda; rs: number | null;
  /** FB-385: ingreso por granos: lo aplicado a contratos (por defecto) o toda la producción valorizada */
  ingreso: "contratos" | "produccion";
}
type SP = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const id = (v: string | string[] | undefined) => { const s = uno(v); return s && /^\d+$/.test(s) ? Number(s) : null; };

export async function leerConsulta(sp: SP, rs: number | null = null): Promise<Consulta> {
  const todos = await ciclosDisponibles();
  const actual = cicloActual();
  const pedidos = [sp.ciclo ?? []].flat().flatMap((x) => x.split(",")).filter((x) => /^\d{4}\/\d{4}$/.test(x));
  const ciclos = pedidos.length ? [...new Set(pedidos)].sort() : [todos.includes(actual) ? actual : todos[0] ?? actual];
  const vista = (uno(sp.vista) ?? "consolidado") as Vista;
  const grupo = uno(sp.grupo) as GrupoAgro | undefined, linea = uno(sp.linea) as LineaAgro | undefined, estadoCom = uno(sp.estado) as EstadoComercial | undefined;
  return {
    vista: vista in VISTAS ? vista : "consolidado", ciclos, todosCiclos: [...new Set([...todos, ...ciclos])].sort().reverse(),
    campoId: id(sp.campo), cultivo: uno(sp.cultivo) || null, loteId: id(sp.lote), siembraId: id(sp.siembra),
    grupo: grupo && grupo in GRUPOS_AGRO ? grupo : null, linea: linea && LINEAS_AGRO.some(([k]) => k === linea) ? linea : null,
    estadoCom: estadoCom && estadoCom in ESTADOS_COMERCIALES ? estadoCom : null, moneda: uno(sp.moneda) === "USD" ? "USD" : "ARS", rs,
    ingreso: uno(sp.ingreso) === "produccion" ? "produccion" : "contratos",
  };
}

/** Parámetros de la URL de una consulta (con cambios). */
export function paramsConsulta(c: Consulta, cambios: Record<string, string | null> = {}) {
  const p = new URLSearchParams();
  const base: Record<string, string | null> = {
    vista: c.vista, ciclo: c.ciclos.join(","), campo: c.campoId ? String(c.campoId) : null, cultivo: c.cultivo, lote: c.loteId ? String(c.loteId) : null, siembra: c.siembraId ? String(c.siembraId) : null,
    grupo: c.grupo, linea: c.linea, estado: c.estadoCom, moneda: c.moneda, rs: c.rs ? String(c.rs) : null, ingreso: c.ingreso === "produccion" ? "produccion" : null, ...cambios,
  };
  for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
  return p.toString();
}

const DIM: Partial<Record<Vista, Dimension>> = { consolidado: "empresa", campo: "campo", ciclo: "ciclo", cultivo: "cultivo", lote: "lote", comercializacion: "cultivo" };

/** Datos de la consulta: filas (imputadas a cultivo si hace falta), producción, grupos de la vista y opciones de filtro. */
export async function datosConsulta(c: Consulta) {
  const r = await cargarResultadoAgricola({ ciclos: c.ciclos, rs: c.rs, ingreso: c.ingreso });
  // Por cultivo / lote (o con esos filtros) lo del campo entero se reparte entre sus cultivos
  const porCultivo = ["cultivo", "lote", "comercializacion"].includes(c.vista) || !!c.cultivo || !!c.loteId || !!c.siembraId;
  const imputadas = porCultivo ? imputarACultivos(r.filas, r.produccion, r.tabla) : r.filas;
  const { filas: f0, produccion: p0 } = filtrar(imputadas, r.produccion, c);
  const filas = c.siembraId ? f0.filter((x) => x.siembraId === c.siembraId) : f0;
  const produccion = c.siembraId ? p0.filter((x) => x.siembra.siembraId === c.siembraId) : p0;
  const dim = DIM[c.vista] ?? "empresa";
  const grupos = ordenar(agrupar(filas, produccion, dim), dim);
  const empresa = agrupar(filas, produccion, "empresa")[0] ?? null;
  // FB-277: el consolidado muestra una columna por cereal (lo del campo entero, repartido entre sus cultivos por ha)
  const fc = porCultivo ? { filas, produccion } : filtrar(imputarACultivos(r.filas, r.produccion, r.tabla), r.produccion, c);
  const filasCultivo = c.siembraId ? fc.filas.filter((x) => x.siembraId === c.siembraId) : fc.filas; // FB-427: lo que forma cada columna del consolidado
  const gruposCultivo = ordenar(agrupar(filasCultivo, produccion, "cultivo"), "cultivo");
  // Opciones de filtro (de todo lo cargado en las campañas elegidas)
  const opciones = {
    campos: uniq(r.filas.filter((x) => x.campoId).map((x) => [String(x.campoId), x.campo] as [string, string])),
    cultivos: [...new Set(r.produccion.map((p) => p.siembra.cultivo!).filter(Boolean))].sort(),
    lotes: uniq(r.produccion.filter((p) => !c.campoId || p.siembra.campoId === c.campoId).map((p) => [String(p.siembra.loteId), `${p.siembra.campo} · ${p.siembra.lote}`] as [string, string])),
  };
  return { ...r, filas, filasCultivo, produccion, grupos, gruposCultivo, empresa, dim, opciones, todasLasFilas: imputadas };
}
export type DatosConsulta = Awaited<ReturnType<typeof datosConsulta>>;

const uniq = (xs: [string, string][]) => [...new Map(xs).entries()].sort((a, b) => a[1].localeCompare(b[1]));
function ordenar(gs: Grupo[], dim: Dimension) {
  if (dim === "ciclo") return gs.sort((a, b) => a.clave.localeCompare(b.clave));
  // lo sin imputar / sin cultivo, al final
  const ult = (g: Grupo) => (g.campoId === null || g.nombre === "Sin cultivo" ? 1 : 0);
  return gs.sort((a, b) => ult(a) - ult(b) || a.nombre.localeCompare(b.nombre) || (a.detalle ?? "").localeCompare(b.detalle ?? ""));
}

/** Movimientos de la consulta con los filtros de tipo de gasto (grupo / línea). */
export function movimientosDe(filas: Fila[], c: Pick<Consulta, "grupo" | "linea">) {
  return filas.filter((f) => (!c.grupo || f.grupo === c.grupo) && (!c.linea || f.linea === c.linea)).sort((a, b) => (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0));
}

/** Partes de la producción con el filtro de estado de comercialización. */
export function partesDe(produccion: Produccion[], estado: EstadoComercial | null) {
  return produccion.flatMap((p) => p.partes.filter((x) => !estado || x.estado === estado).map((x) => ({ p, x })));
}
export const sumaDec = (xs: Decimal[]) => xs.reduce((a, x) => a.add(x), new Decimal(0));

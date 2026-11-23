// Rentabilidad de flota (FB-161): lectura de los filtros de la pantalla (y de las exportaciones) y armado de los datos.
import { prisma } from "../db";
import { mesIsoDe, NOMBRE_RETORNO, type TipoViaje } from "./calculos";
import { periodoFlota, equiposFlota } from "./motor";
import type { FiltrosRF, Nivel } from "./agregados";

// FB-260: se sacó la vista «Rentabilidad por viaje» (el enlace viejo abre el estado de resultados)
export type Vista = "estado" | "comparativo" | "evolucion";
export interface Consulta { vista: Vista; nivel: Nivel; desde: string; hasta: string; fila: string | null; campania: number | null; f: FiltrosRF }

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const id = (v?: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** Lee los filtros (por defecto: los últimos 6 meses, toda la flota por tractor). Una campaña fija el período. */
export async function leerConsulta(sp: Record<string, string | undefined>): Promise<Consulta> {
  const hoy = new Date();
  const actual = mesIsoDe(hoy);
  const hace5 = mesIsoDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 5, 1)));
  let desde = MES.test(sp.desde ?? "") ? sp.desde! : hace5;
  let hasta = MES.test(sp.hasta ?? "") && sp.hasta! >= desde ? sp.hasta! : actual < desde ? desde : actual;
  const campania = id(sp.campania);
  if (campania) {
    const c = await prisma.campania.findUnique({ where: { id: campania } });
    if (c?.fechaInicio) { desde = mesIsoDe(c.fechaInicio); hasta = c.fechaFin ? mesIsoDe(c.fechaFin) : actual; if (hasta < desde) hasta = desde; }
  }
  const vista = (["estado", "comparativo", "evolucion"].includes(sp.vista ?? "") ? sp.vista : "estado") as Vista;
  const nivel = (["camion", "acoplado", "conjunto", "flota"].includes(sp.nivel ?? "") ? sp.nivel : "camion") as Nivel;
  const tipo = ["IDA", "RETORNO", "INTERNO"].includes(sp.tipo ?? "") ? (sp.tipo as TipoViaje) : null;
  return {
    vista, nivel, desde, hasta, campania, fila: sp.fila && /^[\d|]+$/.test(sp.fila) ? sp.fila : null,
    f: { camionId: id(sp.camion), acopladoId: id(sp.acoplado), choferId: id(sp.chofer), clienteId: id(sp.cliente), tipoViaje: tipo, zonaId: id(sp.zona) },
  };
}

/** Parámetros de la URL que representan la consulta (para links y exportaciones). */
export function paramsConsulta(c: Consulta, cambios: Record<string, string | null> = {}) {
  const p: Record<string, string> = { vista: c.vista, nivel: c.nivel, desde: c.desde, hasta: c.hasta };
  if (c.campania) p.campania = String(c.campania);
  if (c.fila) p.fila = c.fila;
  const f = c.f;
  for (const [k, v] of [["camion", f.camionId], ["acoplado", f.acopladoId], ["chofer", f.choferId], ["cliente", f.clienteId], ["tipo", f.tipoViaje], ["zona", f.zonaId]] as const) if (v) p[k] = String(v);
  for (const [k, v] of Object.entries(cambios)) { if (v === null) delete p[k]; else p[k] = v; }
  return new URLSearchParams(p).toString();
}

/** Datos del período y nombres para mostrar. */
export async function datosConsulta(c: Consulta) {
  const [meses, equipos] = await Promise.all([periodoFlota(c.desde, c.hasta), equiposFlota()]);
  const cat = new Map(equipos.map((e) => [e.id, e.categoria]));
  const nombreEq = new Map(equipos.map((e) => [e.id, e.nombre]));
  const nombreFila = (clave: string) => {
    if (clave === "flota") return "Toda la flota";
    if (!clave.includes("|")) return nombreEq.get(Number(clave)) ?? `Equipo ${clave}`;
    const [t, a] = clave.split("|");
    return t && a ? `${nombreEq.get(Number(t))} + ${nombreEq.get(Number(a))}` : t ? `${nombreEq.get(Number(t))} (sin acoplado)` : `${nombreEq.get(Number(a))} (sin tractor)`;
  };
  return { meses, equipos, cat, nombreEq, nombreFila };
}

export const ETIQUETA_TIPO: Record<TipoViaje, string> = { IDA: "Ida (flete)", RETORNO: "Retorno", INTERNO: "Interno (movimiento interno)" };
export { NOMBRE_RETORNO };
const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
export const etiquetaMes = (m: string) => `${NOMBRE_MES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

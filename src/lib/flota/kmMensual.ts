// Km totales por camión y mes (FB-088). Los carga Administración (permiso km_equipos.editar): a mano o con planilla
// (Mes | Camión | Km | Observaciones) o el informe diario del GPS (Entidad | Fecha GPS | Distancia recorrida (km),
// FB-089): las filas por día se suman por camión y mes. El camión se reconoce por interno, patente o nombre del equipo
// (tractor + acoplado: los km van al tractor). Volver a cargar un mes ya informado lo reemplaza (queda en la auditoría).
// El estado de resultados de camiones usa estos km, si están, en vez de los del odómetro de las cargas de combustible.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { numeroPlanilla } from "../viajes/importar";

export const MAX_FILAS_KM = 3000;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const compacto = (s: string) => norm(s).replace(/ /g, "");
const dosDigitos = (n: number) => String(n).padStart(2, "0");
export const fechaMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);
export const mesIso = (d: Date) => `${d.getUTCFullYear()}-${dosDigitos(d.getUTCMonth() + 1)}`;

/** Mes de la planilla → "aaaa-mm": "09/2026", "9/26", "2026-09", "01/09/2026", "sep-26", "septiembre 2026", fecha de Excel. */
export function mesDePlanilla(t: string): string | null {
  const s = t.trim();
  if (!s) return null;
  const arma = (a: number, m: number) => (m >= 1 && m <= 12 && a >= 2000 && a <= 2100 ? `${a}-${dosDigitos(m)}` : null);
  const anio = (y: string) => Number(y.length === 2 ? `20${y}` : y);
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})(-\d{1,2})?/.exec(s))) return arma(Number(m[1]), Number(m[2]));
  if ((m = /^\d{1,2}[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) return arma(anio(m[2]), Number(m[1]));
  if ((m = /^(\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) return arma(anio(m[2]), Number(m[1]));
  if (/^\d{5}$/.test(s)) return mesIso(new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000));
  if ((m = /^([a-z]+)\s*(?:de\s*)?(?:del?\s*)?(\d{2}|\d{4})$/.exec(norm(s)))) {
    const i = MESES.indexOf(m[1].slice(0, 3)) + (m[1].startsWith("set") ? 10 : 1);
    return i > 0 ? arma(anio(m[2]), i) : null;
  }
  return null;
}

type Camiones = { id: number; interno: string; patente: string | null; categoria: string; activo: boolean }[];
async function catalogo(db: Tx | typeof prisma = prisma) {
  const [equipos, unidades] = await Promise.all([
    db.equipo.findMany({ select: { id: true, interno: true, patente: true, categoria: true, activo: true } }),
    db.unidad.findMany({ select: { nombre: true, camionId: true } }),
  ]);
  return { equipos: equipos as Camiones, unidades };
}

/** Camión por interno, patente o nombre del equipo (tractor + acoplado). */
function buscarCamion(texto: string, c: Awaited<ReturnType<typeof catalogo>>): { id?: number; nombre?: string; error?: string; aviso?: string } {
  const k = compacto(texto);
  let e = c.equipos.find((x) => compacto(x.interno) === k || (x.patente && compacto(x.patente) === k));
  let aviso: string | undefined;
  if (!e) {
    const u = c.unidades.find((x) => compacto(x.nombre) === k);
    if (u) { e = c.equipos.find((x) => x.id === u.camionId); aviso = `equipo «${u.nombre}»: se carga a su tractor`; }
  }
  if (!e) return { error: `no se encontró el camión “${texto}” (interno, patente o nombre del equipo)` };
  if (e.categoria !== "CAMION") return { error: `“${texto}” no es un tractor/camión: los km se cargan al tractor` };
  return { id: e.id, nombre: `${e.interno}${e.patente ? ` (${e.patente})` : ""}`, aviso: [aviso, e.activo ? "" : "el camión está inactivo"].filter(Boolean).join("; ") || undefined };
}

const kmValido = (v: string | null) => v !== null && v !== "NaN" && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 500000;

/** Carga a mano: guarda (o reemplaza) los km del camión en ese mes; km vacío = quita el dato. */
export async function guardarKmMensual(e: { equipoId: number; mes: string; km: string | null; observaciones?: string | null }, usuarioId: number) {
  if (!/^\d{4}-\d{2}$/.test(e.mes)) throw new Error("Elegí el mes");
  const camion = await prisma.equipo.findFirst({ where: { id: e.equipoId, categoria: "CAMION" } });
  if (!camion) throw new Error("Elegí el camión");
  const mes = fechaMes(e.mes);
  const clave = { equipoId_mes: { equipoId: camion.id, mes } };
  return prisma.$transaction(async (tx) => {
    const antes = await tx.kmMensualEquipo.findUnique({ where: clave });
    if (e.km === null || e.km === "") {
      if (!antes) throw new Error("Ese mes no tenía km cargados");
      await tx.kmMensualEquipo.delete({ where: clave });
      await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "km_equipos", registroId: antes.id, antes }, tx);
      return { quitado: true, camion: camion.interno };
    }
    if (!kmValido(e.km)) throw new Error("Km inválidos: número entero, sin decimales");
    const x = await tx.kmMensualEquipo.upsert({ where: clave, create: { equipoId: camion.id, mes, km: Number(e.km), observaciones: e.observaciones?.trim() || null, usuarioId }, update: { km: Number(e.km), observaciones: e.observaciones?.trim() || null, usuarioId } });
    await auditar({ usuarioId, operacion: antes ? "EDITAR" : "CREAR", modulo: "km_equipos", registroId: x.id, antes, despues: x }, tx);
    return { quitado: false, camion: camion.interno };
  });
}

/** Km informados por camión y mes ("aaaa-mm") entre dos meses inclusive. */
export async function kmInformados(desde: string, hasta: string, db: Tx | typeof prisma = prisma) {
  const filas = await db.kmMensualEquipo.findMany({ where: { mes: { gte: fechaMes(desde), lte: fechaMes(hasta) } } });
  const r = new Map<string, number>();
  for (const f of filas) r.set(`${f.equipoId}|${mesIso(f.mes)}`, f.km);
  return r;
}

// ——— Importación ———
type Col = "mes" | "camion" | "km" | "obs";
const SIN: [Col, RegExp][] = [
  ["mes", /^(mes|periodo|fecha)/],
  ["camion", /^(camion|tractor|vehiculo|equipo|unidad|interno|patente|dominio|entidad)/],
  ["km", /^(km|kilometr|recorrid|distancia)/],
  ["obs", /^(observ|detalle|descrip|nota)/],
];
function detectar(enc: string[]) {
  const usados = new Set<Col>();
  return enc.map((h) => {
    const n = norm(String(h ?? "").replace(/\*/g, ""));
    const c = n ? SIN.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null : null;
    if (c) usados.add(c);
    return c;
  });
}

export interface FilaKm { n: number; mesTexto: string; mes: string | null; camionTexto: string; equipoId: number | null; camion?: string; kmTexto: string; km: string | null; observaciones: string; anterior?: number | null; errores: string[]; avisos: string[]; dias?: number; hasta?: number; notasSuma?: string[]; firma?: string; diario?: { fecha: string; km: string }[] }

/** "26-08-2026", "26/08/26" o "2026-08-26" → "2026-08-26". */
export function diaIso(t: string): string | null {
  const s = t.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${dosDigitos(Number(m[2]))}-${dosDigitos(Number(m[3]))}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${dosDigitos(Number(m[2]))}-${dosDigitos(Number(m[1]))}`;
  return null;
}
export interface PreviaKm { columnas: { titulo: string; uso: string }[]; filas: FilaKm[] }
export interface ResultadoKm { nuevos: number; reemplazados: number; km: number }

export async function prepararImportacionKm(matriz: string[][]): Promise<PreviaKm> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => String(c ?? "").trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const iEnc = utiles.findIndex(({ f }) => { const c = detectar(f); return c.includes("mes") && c.includes("camion") && c.includes("km"); });
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos (Mes, Camión, Km)");
  const cols = detectar(utiles[iEnc].f);
  const resto = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => String(c ?? "").toLowerCase().includes("borrar esta fila")));
  if (resto.length > MAX_FILAS_KM) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_KM}`);
  const val = (f: string[], c: Col) => { const j = cols.indexOf(c); return j < 0 ? "" : String(f[j] ?? "").trim(); };
  // Firma de la fila (todas las columnas menos el número de orden) para reconocer filas repetidas idénticas
  const sinOrden = utiles[iEnc].f.map((t) => /^(orden|n(ro|umero)?|#|item)$/.test(norm(String(t ?? ""))));
  const sueltas: FilaKm[] = resto.filter(({ f }) => val(f, "mes") || val(f, "camion")).map(({ f, n }) => ({
    firma: f.map((c, j) => (sinOrden[j] ? "" : String(c ?? "").trim())).join("|"),
    n, mesTexto: val(f, "mes"), mes: mesDePlanilla(val(f, "mes")), camionTexto: val(f, "camion"), equipoId: null,
    kmTexto: val(f, "km"), km: numeroPlanilla(val(f, "km")), observaciones: val(f, "obs"), errores: [], avisos: [],
  }));
  const filas = sumarPorDia(sueltas);
  await analizar(filas);
  const usos: Record<Col, string> = { mes: "Mes", camion: "Camión", km: "Km", obs: "Observaciones" };
  return { columnas: utiles[iEnc].f.map((t, j) => ({ titulo: String(t ?? "").trim() || "(sin título)", uso: cols[j] ? usos[cols[j]!] : "no se usa" })), filas };
}

/** Fecha con día ("26-08-2026", "2026-08-26"): es un recorrido diario (informe del GPS), no el total del mes. */
const esDiaria = (t: string) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(t.trim()) || /^\d{4}-\d{1,2}-\d{1,2}/.test(t.trim());

/**
 * Informe diario del GPS (FB-089): las filas con fecha del día se suman por camión y mes (km redondeados al entero).
 * Una fila con error (fecha o km inválidos) no se suma y se muestra sola. El GPS repite a veces un día al cambiar
 * de mes: una fila idéntica a otra (todas las columnas menos el orden) se cuenta una vez; si difiere, se suman las dos.
 */
export function sumarPorDia(filas: FilaKm[]): FilaKm[] {
  const out: FilaKm[] = [];
  const grupos = new Map<string, { fila: FilaKm; total: Decimal; dias: Set<string>; firmas: Set<string>; notas: string[] }>();
  for (const f of filas) {
    const ok = f.mes && f.camionTexto && f.km !== null && f.km !== "NaN" && Number(f.km) >= 0;
    if (!esDiaria(f.mesTexto) || !ok) { out.push(f); continue; }
    const clave = `${compacto(f.camionTexto)}|${f.mes}`;
    let g = grupos.get(clave);
    if (!g) { g = { fila: { ...f, mesTexto: f.mes! }, total: new Decimal(0), dias: new Set(), firmas: new Set(), notas: [] }; grupos.set(clave, g); out.push(g.fila); }
    const dia = f.mesTexto.trim().replace(/-/g, "/"), firma = f.firma ?? `${dia}|${f.km}`;
    g.fila.hasta = f.n;
    if (g.firmas.has(firma)) { g.notas.push(`fila ${f.n} (${dia}) idéntica a otra: no se sumó`); continue; }
    if (g.dias.has(dia)) g.notas.push(`fila ${f.n}: el ${dia} aparece otra vez con datos distintos: se sumaron las dos`);
    g.firmas.add(firma); g.dias.add(dia); g.total = g.total.add(f.km!);
    // FB-174: también el km de cada día (si un día aparece dos veces con datos distintos, se suman)
    const iso = diaIso(f.mesTexto);
    if (iso) {
      g.fila.diario ??= [];
      const d = g.fila.diario.find((x) => x.fecha === iso);
      if (d) d.km = new Decimal(d.km).add(f.km!).toString(); else g.fila.diario.push({ fecha: iso, km: new Decimal(f.km!).toString() });
    }
  }
  for (const g of grupos.values()) {
    g.fila.km = g.total.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString();
    g.fila.kmTexto = g.total.toNumber().toLocaleString("es-AR", { maximumFractionDigits: 2 });
    g.fila.dias = g.dias.size;
    g.fila.notasSuma = g.notas;
  }
  return out;
}

async function analizar(filas: FilaKm[], db: Tx | typeof prisma = prisma) {
  const cat = await catalogo(db);
  const meses = filas.map((f) => f.mes).filter((x): x is string => !!x).sort();
  const previos = meses.length ? await kmInformados(meses[0], meses.at(-1)!, db) : new Map<string, number>();
  const actual = mesIso(new Date());
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = []; f.equipoId = null; f.camion = undefined; f.anterior = null;
    if (!f.mesTexto) f.errores.push("falta el mes");
    else if (!f.mes) f.errores.push(`mes “${f.mesTexto}” inválido (mm/aaaa)`);
    else if (f.mes > actual) f.errores.push("el mes es futuro");
    if (!f.camionTexto) f.errores.push("falta el camión");
    else {
      const c = buscarCamion(f.camionTexto, cat);
      if (c.error) f.errores.push(c.error); else { f.equipoId = c.id!; f.camion = c.nombre; if (c.aviso) f.avisos.push(c.aviso); }
    }
    if (f.km === null) f.errores.push("faltan los km");
    else if (!kmValido(f.km)) f.errores.push(`km inválidos “${f.kmTexto}” (número entero)`);
    if (f.errores.length) continue;
    const clave = `${f.equipoId}|${f.mes}`;
    if (vistos.has(clave)) { f.errores.push(`el mismo camión y mes está en la fila ${vistos.get(clave)}`); continue; }
    if (f.dias) f.avisos.push(`suma de ${f.dias} día(s) del informe`, ...(f.notasSuma ?? []));
    vistos.set(clave, f.n);
    const ant = previos.get(clave);
    if (ant !== undefined) { f.anterior = ant; if (ant !== Number(f.km)) f.avisos.push(`reemplaza los ${ant.toLocaleString("es-AR")} km cargados antes`); else f.avisos.push("ya estaba cargado igual"); }
  }
}

export async function confirmarImportacionKm(entrada: FilaKm[], usuarioId: number): Promise<{ ok: true; r: ResultadoKm } | { ok: false; errores: string[] }> {
  const filas = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    let nuevos = 0, reemplazados = 0, km = 0;
    for (const f of filas) {
      const clave = { equipoId_mes: { equipoId: f.equipoId!, mes: fechaMes(f.mes!) } };
      const antes = await tx.kmMensualEquipo.findUnique({ where: clave });
      const x = await tx.kmMensualEquipo.upsert({ where: clave, create: { equipoId: f.equipoId!, mes: fechaMes(f.mes!), km: Number(f.km), observaciones: f.observaciones || null, usuarioId }, update: { km: Number(f.km), observaciones: f.observaciones || null, usuarioId } });
      // FB-174: el detalle por día del mes se reemplaza por el del archivo (un total mensual sin días lo borra)
      const ini = fechaMes(f.mes!), fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
      await tx.kmDiarioEquipo.deleteMany({ where: { equipoId: f.equipoId!, fecha: { gte: ini, lte: fin } } });
      const dias = (Array.isArray(f.diario) ? f.diario : []).filter((d) => typeof d?.fecha === "string" && d.fecha.startsWith(f.mes!) && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) && Number.isFinite(Number(d.km)) && Number(d.km) >= 0 && Number(d.km) <= 5000);
      if (dias.length) await tx.kmDiarioEquipo.createMany({ data: dias.map((d) => ({ equipoId: f.equipoId!, fecha: new Date(`${d.fecha}T00:00:00Z`), km: new Decimal(d.km).toDecimalPlaces(2).toString(), usuarioId })), skipDuplicates: true });
      if (antes) reemplazados++; else nuevos++;
      km += Number(f.km);
      await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "km_equipos", registroId: x.id, antes, despues: x }, tx);
    }
    return { ok: true as const, r: { nuevos, reemplazados, km } };
  }, { timeout: 120000 });
}

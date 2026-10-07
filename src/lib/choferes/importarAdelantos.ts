// Importación masiva de adelantos a choferes (FB-074) desde una planilla: Fecha | Chofer | Importe | Concepto.
// Mismo criterio que la importación de viajes: vista previa con errores por fila, y la confirmación vuelve a analizar
// todo contra la base y guarda en una sola transacción (entran todos o ninguno). No duplica: un adelanto del mismo
// chofer, con la misma fecha e importe (ya cargado o repetido en el archivo), da error.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { siguienteNumero, numeroComprobante } from "../talonarios";
import { buscarChofer, fechaIsoImport, numeroPlanilla } from "../viajes/importar";

export const MAX_FILAS_ADELANTOS = 2000;

type Columna = "fecha" | "chofer" | "importe" | "concepto";
const SINONIMOS: [Columna, RegExp][] = [
  ["fecha", /^(fecha|dia)/],
  ["chofer", /^(chofer|conductor|camionero|apellido)/],
  ["importe", /^(importe|monto|adelanto|valor|\$|total)/],
  ["concepto", /^(concepto|detalle|descripcion|observ|motivo)/],
];
const NOMBRE_USO: Record<Columna, string> = { fecha: "Fecha", chofer: "Chofer", importe: "Importe", concepto: "Concepto" };

export interface FilaAdelanto {
  n: number;
  fechaTexto: string;
  fecha: string | null;
  chofer: string;
  choferNombre?: string;
  importeTexto: string;
  importe: string | null;
  concepto: string;
  errores: string[];
  avisos: string[];
}
export interface PreviaAdelantos { columnas: { titulo: string; uso: string }[]; filas: FilaAdelanto[]; total: string }
export interface ResultadoAdelantos { adelantos: number; total: string; choferes: number; desde: string | null; hasta: string | null }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim();

function detectarColumnas(encabezado: string[]): (Columna | null)[] {
  const usados = new Set<Columna>();
  return encabezado.map((h) => {
    const n = norm(h.replace(/\*/g, ""));
    if (!n) return null;
    const c = SINONIMOS.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null;
    if (c) usados.add(c);
    return c;
  });
}

export async function prepararImportacionAdelantos(matriz: string[][]): Promise<PreviaAdelantos> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => c.trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const iEnc = utiles.findIndex(({ f }) => { const c = detectarColumnas(f); return c.includes("fecha") && c.includes("chofer") && c.includes("importe"); });
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos (Fecha, Chofer, Importe, Concepto)");
  const cols = detectarColumnas(utiles[iEnc].f);
  const resto = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => c.includes("borrar esta fila")));
  if (resto.length > MAX_FILAS_ADELANTOS) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_ADELANTOS}`);
  const val = (f: string[], c: Columna) => { const j = cols.indexOf(c); return j < 0 ? "" : (f[j] ?? "").trim(); };
  const filas: FilaAdelanto[] = resto
    .filter(({ f }) => val(f, "fecha") || val(f, "chofer")) // filas de totales o subtítulos no son adelantos
    .map(({ f, n }) => ({ n, fechaTexto: val(f, "fecha"), fecha: null, chofer: val(f, "chofer"), importeTexto: val(f, "importe"), importe: null, concepto: val(f, "concepto"), errores: [], avisos: [] }));
  await analizar(filas, prisma);
  const total = filas.filter((f) => !f.errores.length && f.importe).reduce((a, f) => a.add(f.importe!), new Decimal(0)).toString();
  return { columnas: utiles[iEnc].f.map((t, j) => ({ titulo: t.trim() || "(sin título)", uso: cols[j] ? NOMBRE_USO[cols[j]!] : "no se usa" })), filas, total };
}

async function analizar(filas: FilaAdelanto[], db: Tx | typeof prisma) {
  const choferes = await db.chofer.findMany({ select: { id: true, nombre: true, apellido: true, dni: true, activo: true, modalidadLiquidacion: true } });
  const hoy = new Date().toISOString().slice(0, 10);
  for (const f of filas) {
    f.errores = []; f.avisos = []; f.choferNombre = undefined;
    f.fecha = f.fechaTexto ? fechaIsoImport(f.fechaTexto) : null;
    if (!f.fechaTexto) f.errores.push("falta la fecha");
    else if (!f.fecha) f.errores.push(`fecha inválida “${f.fechaTexto}” (usá dd/mm/aaaa)`);
    else if (f.fecha > hoy) f.errores.push("la fecha es posterior a hoy");
    const imp = numeroPlanilla(f.importeTexto);
    f.importe = imp && imp !== "NaN" && Number(imp) > 0 ? new Decimal(imp).toDecimalPlaces(2).toString() : null;
    if (!f.importeTexto) f.errores.push("falta el importe");
    else if (!f.importe) f.errores.push(`importe inválido “${f.importeTexto}”`);
    if (!f.concepto) f.errores.push("falta el concepto");
    const ch = buscarChofer(f.chofer, choferes);
    if (ch.error) f.errores.push(ch.error);
    else if (ch.chofer) { f.choferNombre = `${ch.chofer.apellido}, ${ch.chofer.nombre}`; if (!ch.chofer.activo) f.avisos.push("el chofer está dado de baja"); }
  }
  // Repetidos: mismo chofer, fecha e importe (ya cargado y no anulado, o dos veces en el archivo)
  const ids = (f: FilaAdelanto) => buscarChofer(f.chofer, choferes).chofer?.id;
  const fechas = [...new Set(filas.map((f) => f.fecha).filter((x): x is string => !!x))].map((x) => new Date(`${x}T00:00:00.000Z`));
  const existentes = fechas.length ? await db.adelantoChofer.findMany({ where: { anulado: false, fecha: { in: fechas } }, select: { choferId: true, fecha: true, importe: true, numero: true } }) : [];
  const vistos = new Map<string, number>();
  for (const f of filas) {
    const id = ids(f);
    if (!id || !f.fecha || !f.importe) continue;
    const ya = existentes.find((a) => a.choferId === id && a.fecha.toISOString().slice(0, 10) === f.fecha && new Decimal(a.importe.toString()).eq(f.importe!));
    if (ya) { f.errores.push(`ya está cargado (adelanto ${numeroComprobante("ADELANTO", ya.numero)} del mismo chofer, fecha e importe)`); continue; }
    const k = `${id}|${f.fecha}|${f.importe}`;
    if (vistos.has(k)) f.errores.push(`repetido: igual chofer, fecha e importe que la fila ${vistos.get(k)}`);
    else vistos.set(k, f.n);
  }
}

export async function confirmarImportacionAdelantos(entrada: FilaAdelanto[], usuarioId: number): Promise<{ ok: true; r: ResultadoAdelantos } | { ok: false; errores: string[] }> {
  if (entrada.length > MAX_FILAS_ADELANTOS) return { ok: false, errores: [`Máximo ${MAX_FILAS_ADELANTOS} filas por importación`] };
  const filas: FilaAdelanto[] = entrada.map((f) => ({ n: Number(f.n), fechaTexto: String(f.fechaTexto ?? ""), fecha: null, chofer: String(f.chofer ?? ""), importeTexto: String(f.importeTexto ?? ""), importe: null, concepto: String(f.concepto ?? "").trim().slice(0, 200), errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const mal = filas.filter((f) => f.errores.length);
    if (mal.length) return { ok: false as const, errores: mal.map((f) => `Fila ${f.n}: ${f.errores.join(" · ")}`) };
    const choferes = await tx.chofer.findMany({ select: { id: true, nombre: true, apellido: true, dni: true, activo: true, modalidadLiquidacion: true } });
    const orden = [...filas].sort((a, b) => a.fecha!.localeCompare(b.fecha!) || a.n - b.n); // numeración en orden de fecha
    let total = new Decimal(0);
    const usados = new Set<number>();
    for (const f of orden) {
      const choferId = buscarChofer(f.chofer, choferes).chofer!.id;
      const x = await tx.adelantoChofer.create({ data: { numero: await siguienteNumero(tx, "ADELANTO"), choferId, fecha: new Date(`${f.fecha}T00:00:00.000Z`), importe: f.importe!, concepto: f.concepto, usuarioId } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "adelantos", registroId: x.id, despues: { ...x, origen: "importación" } }, tx);
      total = total.add(f.importe!);
      usados.add(choferId);
    }
    return { ok: true as const, r: { adelantos: orden.length, total: total.toString(), choferes: usados.size, desde: orden[0]?.fecha ?? null, hasta: orden.at(-1)?.fecha ?? null } };
  }, { timeout: 120000, maxWait: 20000 });
}

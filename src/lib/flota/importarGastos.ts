// Importación de gastos de flota que varían mes a mes (FB-081): leyes sociales, seguro, patente, rastreo satelital,
// revisión técnica y otros. Planilla: Fecha | Camión | Tipo de gasto | Importe | N° de factura | Descripción.
// Mismo criterio que las otras importaciones: vista previa con errores por fila y confirmación que vuelve a analizar
// todo y guarda en una sola transacción (todo o nada). No duplica: el mismo gasto ya cargado (misma factura, o mismo
// vehículo, fecha, tipo e importe) da error. Lo que falte se carga a mano en Flota → Gastos de flota.
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { fechaIsoImport, numeroPlanilla } from "../viajes/importar";

export const MAX_FILAS_GASTOS = 3000;
export const TIPOS_GASTO: Record<string, string> = { LEYES_SOCIALES: "Leyes sociales", SEGURO: "Seguro", PATENTE: "Patente", RASTREO: "Rastreo satelital", VTV: "Revisión técnica", LAVADO: "Lavado", MULTA: "Multa", PEAJE: "Peaje", OTRO: "Otros" };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const compacto = (s: string) => norm(s).replace(/ /g, "");

export function tipoDeGasto(t: string): string | null {
  const n = norm(t);
  if (!n) return null;
  if (/ley|social|cargas? soc|f ?931|aporte|contribuc/.test(n)) return "LEYES_SOCIALES";
  if (/seguro|poliza/.test(n)) return "SEGURO";
  if (/peaje|telepeaje|autopista/.test(n)) return "PEAJE";
  if (/patente|automotor|rentas/.test(n)) return "PATENTE";
  if (/rastreo|satelit|gps|monitoreo/.test(n)) return "RASTREO";
  if (/revision|tecnica|vtv|rto/.test(n)) return "VTV";
  if (/lavad/.test(n)) return "LAVADO";
  if (/multa|infracc/.test(n)) return "MULTA";
  if (/otro/.test(n)) return "OTRO";
  return "?";
}

type Col = "fecha" | "camion" | "tipo" | "importe" | "factura" | "descripcion";
const SIN: [Col, RegExp][] = [
  ["fecha", /^(fecha|dia|mes)/],
  ["camion", /^(camion|tractor|vehiculo|equipo|unidad|interno|patente|dominio)/],
  ["tipo", /^(tipo|categoria|concepto|gasto)/],
  ["importe", /^(importe|monto|total|valor|\$)/],
  ["factura", /(factura|comprobante|n(ro|umero)? ?(de )?fac)/],
  ["descripcion", /^(descrip|detalle|observ)/],
];

export interface FilaGasto {
  n: number; fechaTexto: string; fecha: string | null; camionTexto: string; equipoId: number | null; equipo?: string;
  tipoTexto: string; categoria: string | null; categoriaNombre?: string; importeTexto: string; importe: string | null; numeroFactura: string | null; descripcion: string;
  errores: string[]; avisos: string[];
}
export interface PreviaGastos { columnas: { titulo: string; uso: string }[]; filas: FilaGasto[]; total: string }
export interface ResultadoGastos { gastos: number; total: string }

function detectar(enc: string[]) {
  const usados = new Set<Col>();
  return enc.map((h) => {
    const n = norm(String(h ?? "").replace(/\*/g, ""));
    if (!n) return null;
    // «N° de factura» antes que «Tipo»/«Importe» para no confundir títulos
    const c = (SIN.find(([col, re]) => col === "factura" && !usados.has(col) && re.test(n)) ?? SIN.find(([col, re]) => !usados.has(col) && re.test(n)))?.[0] ?? null;
    if (c) usados.add(c);
    return c;
  });
}

export async function prepararImportacionGastos(matriz: string[][]): Promise<PreviaGastos> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => String(c ?? "").trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const iEnc = utiles.findIndex(({ f }) => { const c = detectar(f); return c.includes("fecha") && c.includes("camion") && c.includes("importe"); });
  if (iEnc < 0) throw new Error("No se encontró la fila de títulos (Fecha, Camión, Tipo de gasto, Importe, N° de factura)");
  const cols = detectar(utiles[iEnc].f);
  const resto = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => String(c ?? "").toLowerCase().includes("borrar esta fila")));
  if (resto.length > MAX_FILAS_GASTOS) throw new Error(`El archivo tiene ${resto.length} filas: el máximo por importación es ${MAX_FILAS_GASTOS}`);
  const val = (f: string[], c: Col) => { const j = cols.indexOf(c); return j < 0 ? "" : String(f[j] ?? "").trim(); };
  const filas: FilaGasto[] = resto
    .filter(({ f }) => val(f, "fecha") || val(f, "camion"))
    .map(({ f, n }) => {
      const imp = numeroPlanilla(val(f, "importe"));
      return {
        n, fechaTexto: val(f, "fecha"), fecha: fechaIsoImport(val(f, "fecha")), camionTexto: val(f, "camion"), equipoId: null,
        tipoTexto: val(f, "tipo"), categoria: tipoDeGasto(val(f, "tipo")), importeTexto: val(f, "importe"), importe: imp,
        numeroFactura: val(f, "factura") || null, descripcion: val(f, "descripcion"), errores: [], avisos: [],
      };
    });
  await analizar(filas);
  const total = filas.filter((x) => !x.errores.length).reduce((a, x) => a + Number(x.importe ?? 0), 0);
  return { columnas: utiles[iEnc].f.map((t, j) => ({ titulo: String(t ?? "").trim() || "(sin título)", uso: cols[j] ? ({ fecha: "Fecha", camion: "Camión", tipo: "Tipo de gasto", importe: "Importe", factura: "N° de factura", descripcion: "Descripción" } as Record<Col, string>)[cols[j]!] : "no se usa" })), filas, total: total.toFixed(2) };
}

async function analizar(filas: FilaGasto[], db: Tx | typeof prisma = prisma) {
  const equipos = await db.equipo.findMany({ select: { id: true, interno: true, patente: true, categoria: true, activo: true } });
  const categorias = await db.categoriaGastoFlota.findMany({ where: { activo: true } }); // FB-150
  const fechas = filas.map((f) => f.fecha).filter((x): x is string => !!x && x !== "?").sort();
  const existentes = fechas.length || filas.some((f) => f.numeroFactura)
    ? await db.gastoFlota.findMany({ where: { activo: true, OR: [...(fechas.length ? [{ fecha: { gte: new Date(`${fechas[0]}T00:00:00Z`), lte: new Date(`${fechas.at(-1)}T00:00:00Z`) } }] : []), { numeroFactura: { in: filas.map((f) => f.numeroFactura).filter((x): x is string => !!x) } }] }, select: { equipoId: true, fecha: true, categoria: true, importe: true, numeroFactura: true } })
    : [];
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = []; f.equipoId = null; f.equipo = undefined;
    if (!f.fechaTexto) f.errores.push("falta la fecha");
    else if (!f.fecha) f.errores.push(`fecha “${f.fechaTexto}” inválida (dd/mm/aaaa)`);
    else if (f.fecha > new Date().toISOString().slice(0, 10)) f.errores.push("la fecha es futura");
    if (!f.camionTexto) f.errores.push("falta el camión (interno o patente)");
    else {
      const k = compacto(f.camionTexto);
      const e = equipos.find((x) => compacto(x.interno) === k || (x.patente && compacto(x.patente) === k));
      if (!e) f.errores.push(`no se encontró el camión “${f.camionTexto}” (interno o patente cargados en Flota)`);
      else { f.equipoId = e.id; f.equipo = `${e.interno}${e.patente ? ` (${e.patente})` : ""}`; if (!e.activo) f.avisos.push("el vehículo está inactivo"); if (e.categoria === "OTRO") f.avisos.push("no es un camión ni un acoplado: no entra en el estado de resultados de camiones"); }
    }
    // FB-150: el tipo puede ser el nombre de cualquier categoría (también las creadas por el usuario); si no, se reconoce
    const cat = f.tipoTexto ? categorias.find((c) => compacto(c.nombre) === compacto(f.tipoTexto) || compacto(c.codigo) === compacto(f.tipoTexto)) ?? categorias.find((c) => c.codigo === tipoDeGasto(f.tipoTexto)) : undefined;
    f.categoria = cat ? cat.codigo : f.tipoTexto ? "?" : null;
    f.categoriaNombre = cat?.nombre;
    if (!f.categoria) f.errores.push("falta el tipo de gasto");
    else if (f.categoria === "?") f.errores.push(`tipo de gasto “${f.tipoTexto}” desconocido (usá el nombre de una categoría de Gastos de flota → Categorías, o creala)`);
    if (f.importe === null) f.errores.push("falta el importe");
    else if (f.importe === "NaN" || Number(f.importe) <= 0) f.errores.push(`importe inválido “${f.importeTexto}”`);
    if (f.errores.length) continue;
    const clave = f.numeroFactura ? `F|${f.equipoId}|${f.categoria}|${compacto(f.numeroFactura)}` : `S|${f.equipoId}|${f.fecha}|${f.categoria}|${Number(f.importe).toFixed(2)}`;
    if (vistos.has(clave)) { f.errores.push(`repetido en la fila ${vistos.get(clave)} del archivo`); continue; }
    vistos.set(clave, f.n);
    const ya = existentes.find((g) => g.equipoId === f.equipoId && g.categoria === f.categoria && (f.numeroFactura
      ? !!g.numeroFactura && compacto(g.numeroFactura) === compacto(f.numeroFactura)
      : g.fecha.toISOString().slice(0, 10) === f.fecha && Number(g.importe) === Number(f.importe)));
    if (ya) f.errores.push(f.numeroFactura ? `la factura ${f.numeroFactura} ya está cargada para este camión` : "ya está cargado (mismo camión, fecha, tipo e importe)");
  }
}

export async function confirmarImportacionGastos(entrada: FilaGasto[], usuarioId: number): Promise<{ ok: true; r: ResultadoGastos } | { ok: false; errores: string[] }> {
  const filas = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    let total = 0;
    const cats = new Map((await tx.categoriaGastoFlota.findMany()).map((c) => [c.codigo, c]));
    for (const f of filas) {
      const g = await tx.gastoFlota.create({ data: {
        fecha: new Date(`${f.fecha}T00:00:00Z`), equipoId: f.equipoId!, categoria: f.categoria!, categoriaId: cats.get(f.categoria!)?.id ?? null, importe: f.importe!, numeroFactura: f.numeroFactura,
        descripcion: f.descripcion || `${cats.get(f.categoria!)?.nombre ?? TIPOS_GASTO[f.categoria!] ?? f.categoria}${f.numeroFactura ? ` · factura ${f.numeroFactura}` : ""}`,
      } });
      total += Number(f.importe);
      await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "gastos_flota", registroId: g.id, despues: g }, tx);
    }
    return { ok: true as const, r: { gastos: filas.length, total: total.toFixed(2) } };
  }, { timeout: 120000 });
}

// Importaciones de agricultura separadas (FB-080), según las planillas modelo aprobadas:
//  · CAMPOS (solo el campo): Campo | Ubicación | Propietario | Hectáreas totales | Tenencia | Inicio contrato |
//    Vencimiento contrato | Forma del arrendamiento | Moneda | Valor por ha | Grano | Ingeniero agrónomo | Observaciones
//  · LOTES POR CAMPAÑA: Campaña | Campo | Lote | Hectáreas | Uso (Agricultura / Ganadería) | Cultivo | Observaciones
// Mismo criterio que el resto de las importaciones: vista previa con errores y avisos por fila; la confirmación vuelve a
// analizar todo contra la base y guarda en una sola transacción (entra todo o nada). Las filas de ejemplo («borrar esta
// fila») no se importan. Reimportar no duplica: lo que ya existe se actualiza con los datos del archivo (y queda auditado).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { contratoDesdePlanilla } from "./contratos";
import { campaniaValida } from "../validaciones";
import { fechaIsoImport, numeroPlanilla } from "../viajes/importar";
import { GRANOS, NOMBRE_GRANO, type Grano } from "../cotizaciones";
import { limitesCiclo } from "./ocupacion";

export const MAX_FILAS_CAMPOS_LOTES = 2000;

export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9/$]+/g, " ").trim();
export const titulo = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s).trim();
export const dec = (t: string | null) => { const p = numeroPlanilla(t ? t.replace(/^(u\$s|us\$|usd|ars)\s*/i, "") : t); return p === null ? null : p === "NaN" ? "NaN" : p; };

type Matriz = string[][];
interface Leida<C extends string> { filas: { f: string[]; n: number }[]; val: (f: string[], c: C) => string; usos: { titulo: string; uso: string }[] }

/** Busca la fila de títulos (puede haber filas de título antes) y devuelve las filas de datos sin las de ejemplo. */
export function leer<C extends string>(matriz: Matriz, sinonimos: [C, RegExp][], nombres: Record<C, string>, obligatorias: C[]): Leida<C> {
  const utiles = matriz.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => f.some((c) => String(c ?? "").trim() !== ""));
  if (!utiles.length) throw new Error("El archivo está vacío");
  const detectar = (enc: string[]) => {
    const usados = new Set<C>();
    return enc.map((h) => {
      const n = norm(String(h ?? "").replace(/\*/g, ""));
      if (!n) return null;
      const c = sinonimos.find(([col, re]) => !usados.has(col) && re.test(n))?.[0] ?? null;
      if (c) usados.add(c);
      return c;
    });
  };
  const iEnc = utiles.findIndex(({ f }) => { const c = detectar(f); return obligatorias.every((o) => c.includes(o)); });
  if (iEnc < 0) throw new Error(`No se encontró la fila de títulos (${obligatorias.map((o) => nombres[o]).join(", ")})`);
  const cols = detectar(utiles[iEnc].f);
  const filas = utiles.slice(iEnc + 1).filter(({ f }) => !f.some((c) => String(c ?? "").toLowerCase().includes("borrar esta fila")));
  if (filas.length > MAX_FILAS_CAMPOS_LOTES) throw new Error(`El archivo tiene ${filas.length} filas: el máximo por importación es ${MAX_FILAS_CAMPOS_LOTES}`);
  return {
    filas,
    val: (f, c) => { const j = cols.indexOf(c); return j < 0 ? "" : String(f[j] ?? "").trim(); },
    usos: utiles[iEnc].f.map((t, j) => ({ titulo: String(t ?? "").trim() || "(sin título)", uso: cols[j] ? nombres[cols[j]!] : "no se usa" })),
  };
}

// ───────────────────────── CAMPOS ─────────────────────────

type ColCampo = "campo" | "ubicacion" | "propietario" | "hectareas" | "tenencia" | "inicio" | "vencimiento" | "forma" | "moneda" | "valor" | "grano" | "agronomo" | "observaciones";
const SIN_CAMPO: [ColCampo, RegExp][] = [
  ["campo", /^(campo|establecimiento|nombre)$/],
  ["ubicacion", /^(ubicac|localidad|zona|lugar|paraje)/],
  ["propietario", /^(propietario|dueno|arrendador)/],
  ["hectareas", /^(hectareas|ha|has|superficie|sup)( totales| total)?/],
  ["tenencia", /^(tenencia|propio|arrend|alquil|condicion)/],
  ["inicio", /^(inicio|desde|comienzo)/],
  ["vencimiento", /^(venc|fin (del )?contrato|hasta)/],
  ["forma", /^(forma|modalidad|tipo) (del )?(arrend|alquil)|^forma$/],
  ["moneda", /^moneda/],
  ["valor", /^(valor|monto|precio|importe|cantidad)( por ha)?/],
  ["grano", /^(grano|cultivo|cereal)/],
  ["agronomo", /(agronom|ingeniero|^ing |asesor)/],
  ["observaciones", /^(observ|nota|coment)/],
];
const NOM_CAMPO: Record<ColCampo, string> = { campo: "Campo", ubicacion: "Ubicación", propietario: "Propietario", hectareas: "Hectáreas totales", tenencia: "Tenencia", inicio: "Inicio contrato", vencimiento: "Vencimiento contrato", forma: "Forma del arrendamiento", moneda: "Moneda", valor: "Valor por ha", grano: "Grano", agronomo: "Ingeniero agrónomo", observaciones: "Observaciones" };

export interface FilaCampoNuevo {
  n: number; campo: string; ubicacion: string | null; propietario: string | null; hectareas: string | null; tenencia: string | null;
  inicio: string | null; vencimiento: string | null; forma: string | null; moneda: string | null; valorHa: string | null; grano: string | null;
  agronomo: string | null; observaciones: string | null;
  textos: Record<string, string>; errores: string[]; avisos: string[];
}
export interface PreviaCamposNuevos { columnas: { titulo: string; uso: string }[]; filas: FilaCampoNuevo[]; resumen: string[] }

const tenenciaDe = (t: string) => { const n = norm(t); return !n ? null : /arrend|alquil/.test(n) ? "ALQUILADO" : /propi/.test(n) ? "PROPIO" : "?"; };
const formaDe = (t: string) => { const n = norm(t); return !n ? null : /cosecha|porcentaje|%/.test(n) ? "PCT_COSECHA" : /carne|kilo|kg/.test(n) ? "CARNE_HA" : /grano|quintal|qq|soja|maiz|trigo/.test(n) ? "GRANO_HA" : /monto|fijo|\$|usd|peso|dolar/.test(n) ? "MONTO_HA" : "?"; };
const monedaDe = (t: string) => { const n = norm(t); return !n ? null : /usd|u\$s|us\$|dolar/.test(n) ? "USD" : /peso|ars|^\$$/.test(n) ? "ARS" : "?"; };
const granoDe = (t: string): Grano | "?" | null => { const n = norm(t); if (!n) return null; return GRANOS.find((g) => norm(NOMBRE_GRANO[g]) === n) ?? "?"; };

export async function prepararImportacionCamposNuevos(matriz: Matriz): Promise<PreviaCamposNuevos> {
  const l = leer(matriz, SIN_CAMPO, NOM_CAMPO, ["campo"]);
  const filas: FilaCampoNuevo[] = l.filas
    .filter(({ f }) => l.val(f, "campo") || l.val(f, "hectareas"))
    .map(({ f, n }) => {
      const v = (c: ColCampo) => l.val(f, c);
      const textos = Object.fromEntries((Object.keys(NOM_CAMPO) as ColCampo[]).map((c) => [c, v(c)]));
      return {
        n, campo: titulo(v("campo")), ubicacion: v("ubicacion") || null, propietario: v("propietario") || null, hectareas: dec(v("hectareas")),
        tenencia: tenenciaDe(v("tenencia")), inicio: v("inicio") ? fechaIsoImport(v("inicio")) ?? "?" : null, vencimiento: v("vencimiento") ? fechaIsoImport(v("vencimiento")) ?? "?" : null,
        forma: formaDe(v("forma")), moneda: monedaDe(v("moneda") || (/usd|u\$s/i.test(v("valor")) ? "USD" : "")), valorHa: dec(v("valor")), grano: granoDe(v("grano")),
        agronomo: v("agronomo") ? titulo(v("agronomo")) : null, observaciones: v("observaciones") || null,
        textos, errores: [], avisos: [],
      };
    });
  await analizarCampos(filas);
  return { columnas: l.usos, filas, resumen: resumenCampos(filas) };
}

async function analizarCampos(filas: FilaCampoNuevo[], db: Tx | typeof prisma = prisma) {
  const [campos, agronomos] = await Promise.all([db.campo.findMany({ select: { id: true, nombre: true } }), db.agronomo.findMany({ select: { nombre: true } })]);
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = [];
    const t = f.textos;
    if (!f.campo) f.errores.push("falta el nombre del campo");
    // Lo que falta no impide importar (el campo queda «a revisar» para completarlo); lo que está mal escrito, sí
    const faltan: string[] = [];
    if (f.hectareas === null) faltan.push("hectáreas totales");
    else if (f.hectareas === "NaN" || Number(f.hectareas) <= 0) f.errores.push(`hectáreas inválidas “${t.hectareas}”`);
    if (!f.tenencia) faltan.push("tenencia (queda Propio)");
    else if (f.tenencia === "?") f.errores.push(`tenencia “${t.tenencia}” inválida (Propio o Alquilado)`);
    if (f.inicio === "?") f.errores.push(`inicio del contrato “${t.inicio}” inválido (dd/mm/aaaa)`);
    if (f.vencimiento === "?") f.errores.push(`vencimiento del contrato “${t.vencimiento}” inválido (dd/mm/aaaa)`);
    if (f.inicio && f.vencimiento && f.inicio !== "?" && f.vencimiento !== "?" && f.vencimiento < f.inicio) f.errores.push("el vencimiento es anterior al inicio del contrato");
    if (!f.forma) faltan.push("forma del arrendamiento");
    else if (f.forma === "?") f.errores.push(`forma del arrendamiento “${t.forma}” inválida (Monto por ha, Grano por ha, Kilos de carne por ha o % de cosecha)`);
    if (f.valorHa === null) faltan.push("valor por ha");
    else if (f.valorHa === "NaN" || Number(f.valorHa) <= 0) f.errores.push(`valor por ha inválido “${t.valor}”`);
    if (faltan.length) f.avisos.push(`faltan ${faltan.join(", ")}: el campo queda «a revisar» para completarlo`);
    if (f.forma === "MONTO_HA") {
      if (!f.moneda) f.errores.push("falta la moneda (Pesos o USD)");
      else if (f.moneda === "?") f.errores.push(`moneda “${t.moneda}” inválida (Pesos o USD)`);
    }
    if (f.forma === "GRANO_HA") {
      if (!f.grano) f.errores.push("falta el grano (ej. Soja)");
      else if (f.grano === "?") f.errores.push(`grano “${t.grano}” sin pizarra en Rosario (Soja, Maíz, Trigo, Girasol o Sorgo)`);
    }
    if (f.tenencia === "PROPIO" && f.forma && !f.errores.length) f.avisos.push("campo propio: el arrendamiento se toma como valor estimado");
    if (f.tenencia === "ALQUILADO" && !f.vencimiento) f.avisos.push("alquilado sin vencimiento del contrato");
    if (f.campo) {
      const k = norm(f.campo);
      if (vistos.has(k)) f.errores.push(`el campo está repetido en el archivo (fila ${vistos.get(k)})`);
      else vistos.set(k, f.n);
      if (campos.some((c) => norm(c.nombre) === k)) f.avisos.push("campo existente: se actualiza con los datos del archivo");
    }
    if (f.agronomo && !agronomos.some((a) => norm(a.nombre) === norm(f.agronomo!))) f.avisos.push(`ingeniero agrónomo nuevo “${f.agronomo}”: se crea`);
  }
}

function resumenCampos(filas: FilaCampoNuevo[]) {
  const ok = filas.filter((f) => !f.errores.length);
  return [`${ok.length} campo(s) para importar`, `${ok.filter((f) => f.tenencia === "ALQUILADO").length} alquilado(s)`, `${ok.filter((f) => f.tenencia === "PROPIO").length} propio(s)`, `${filas.length - ok.length} con errores`];
}

export interface ResultadoCamposNuevos { creados: number; actualizados: number; agronomos: number; avisos?: string[] }

export async function confirmarImportacionCamposNuevos(entrada: FilaCampoNuevo[], usuarioId: number): Promise<{ ok: true; r: ResultadoCamposNuevos } | { ok: false; errores: string[] }> {
  const filas: FilaCampoNuevo[] = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizarCampos(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    const r: ResultadoCamposNuevos = { creados: 0, actualizados: 0, agronomos: 0 };
    const agronomos = await tx.agronomo.findMany();
    const campos = await tx.campo.findMany({ include: { contratos: { where: { activo: true } } } });
    const avisos: string[] = [];
    for (const f of filas) {
      let agronomoId: number | null = null;
      if (f.agronomo) {
        let a = agronomos.find((x) => norm(x.nombre) === norm(f.agronomo!));
        if (!a) { a = await tx.agronomo.create({ data: { nombre: f.agronomo, revisar: true } }); agronomos.push(a); r.agronomos++; await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "agronomos", registroId: a.id, despues: a }, tx); }
        agronomoId = a.id;
      }
      // Las celdas vacías no borran lo que ya está cargado
      const data = {
        ...(f.hectareas ? { superficieTotal: f.hectareas } : {}), ...(f.tenencia ? { tenencia: f.tenencia } : {}),
        ...(f.ubicacion ? { ubicacion: f.ubicacion } : {}), ...(f.propietario ? { propietario: f.propietario } : {}),
        ...(f.inicio ? { inicioContrato: new Date(`${f.inicio}T00:00:00Z`) } : {}), ...(f.vencimiento ? { vencimientoContrato: new Date(`${f.vencimiento}T00:00:00Z`) } : {}),
        ...(agronomoId ? { agronomoId } : {}), ...(f.observaciones ? { observaciones: f.observaciones } : {}),
      };
      const existente = campos.find((c) => norm(c.nombre) === norm(f.campo));
      // FB-178: el arrendamiento de la planilla va al contrato del campo
      const contrato = { forma: f.forma, moneda: f.moneda, grano: f.grano, valorHa: f.valorHa, arrendador: (f.tenencia ?? "") === "ALQUILADO" ? f.propietario : null, inicio: f.inicio, vencimiento: f.vencimiento };
      if (existente) {
        const tieneContrato = existente.contratos.length > 0 || (!!f.forma && !!f.valorHa);
        const c = await tx.campo.update({ where: { id: existente.id }, data: { ...data, revisar: !(existente.superficieTotal ?? f.hectareas) || !tieneContrato } });
        r.actualizados++;
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: c.id, antes: existente, despues: c }, tx);
        const aviso = await contratoDesdePlanilla(tx, c.id, { ...contrato, arrendador: (f.tenencia ?? existente.tenencia) === "ALQUILADO" ? f.propietario ?? existente.propietario : null }, usuarioId);
        if (aviso) avisos.push(`${f.campo}: ${aviso}`);
      } else {
        const c = await tx.campo.create({ data: { nombre: f.campo, ...data, revisar: !agronomoId || !f.hectareas || !f.forma || !f.valorHa } });
        campos.push({ ...c, contratos: [] }); r.creados++;
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: c.id, despues: c }, tx);
        const aviso = await contratoDesdePlanilla(tx, c.id, contrato, usuarioId);
        if (aviso) avisos.push(`${f.campo}: ${aviso}`);
      }
    }
    if (avisos.length) r.avisos = avisos;
    return { ok: true as const, r };
  }, { timeout: 120000 });
}

// ───────────────────────── LOTES POR CAMPAÑA ─────────────────────────

type ColLote = "campania" | "campo" | "lote" | "hectareas" | "uso" | "cultivo" | "observaciones";
const SIN_LOTE: [ColLote, RegExp][] = [
  ["campania", /^(campana|ciclo)/],
  ["campo", /^(campo|establecimiento)$/],
  ["lote", /^(lote|lotes|n(ro|umero)? (de )?lote)$/],
  ["hectareas", /^(hectareas|ha|has|superficie|sup)/],
  ["uso", /^(uso|actividad|destino)/],
  ["cultivo", /^(cultivo|cereal|grano|siembra)/],
  ["observaciones", /^(observ|nota|coment)/],
];
const NOM_LOTE: Record<ColLote, string> = { campania: "Campaña", campo: "Campo", lote: "Lote", hectareas: "Hectáreas", uso: "Uso", cultivo: "Cultivo", observaciones: "Observaciones" };

export interface FilaLote {
  n: number; ciclo: string; campo: string; lote: string; hectareas: string | null; uso: string | null; cultivo: string | null; observaciones: string | null;
  textos: Record<string, string>; errores: string[]; avisos: string[];
}
export interface PreviaLotes { columnas: { titulo: string; uso: string }[]; filas: FilaLote[]; resumen: string[] }

const usoDe = (t: string) => { const n = norm(t); return !n ? null : /ganad|hacienda|vacun/.test(n) ? "GANADERIA" : /agric|cultiv|siembra/.test(n) ? "AGRICULTURA" : "?"; };

export async function prepararImportacionLotes(matriz: Matriz): Promise<PreviaLotes> {
  const l = leer(matriz, SIN_LOTE, NOM_LOTE, ["campania", "campo", "lote"]);
  const filas: FilaLote[] = l.filas
    .filter(({ f }) => l.val(f, "campo") || l.val(f, "lote"))
    .map(({ f, n }) => {
      const v = (c: ColLote) => l.val(f, c);
      return {
        n, ciclo: v("campania").replace(/^\D+/, "").replace(/\s+/g, ""), campo: titulo(v("campo")), lote: v("lote").toUpperCase(), hectareas: dec(v("hectareas")),
        uso: usoDe(v("uso")), cultivo: v("cultivo") ? titulo(v("cultivo")) : null, observaciones: v("observaciones") || null,
        textos: Object.fromEntries((Object.keys(NOM_LOTE) as ColLote[]).map((c) => [c, v(c)])), errores: [], avisos: [],
      };
    });
  await analizarLotes(filas);
  return { columnas: l.usos, filas, resumen: resumenLotes(filas) };
}

async function analizarLotes(filas: FilaLote[], db: Tx | typeof prisma = prisma) {
  const [campos, cultivos] = await Promise.all([
    db.campo.findMany({ include: { lotes: { select: { nombre: true } } } }),
    db.cultivo.findMany({ select: { nombre: true } }),
  ]);
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = [];
    const t = f.textos;
    if (!f.ciclo) f.errores.push("falta la campaña (ej. 2026/2027)");
    else if (!campaniaValida(f.ciclo)) f.errores.push(`campaña “${t.campania}” inválida (ej. 2026/2027)`);
    if (!f.campo) f.errores.push("falta el campo");
    if (!f.lote) f.errores.push("falta el lote");
    if (f.hectareas === null) f.errores.push("faltan las hectáreas");
    else if (f.hectareas === "NaN" || Number(f.hectareas) <= 0) f.errores.push(`hectáreas inválidas “${t.hectareas}”`);
    if (!f.uso) f.errores.push("falta el uso (Agricultura o Ganadería)");
    else if (f.uso === "?") f.errores.push(`uso “${t.uso}” inválido (Agricultura o Ganadería)`);
    if (f.uso === "AGRICULTURA" && !f.cultivo) f.errores.push("falta el cultivo");
    if (f.uso === "GANADERIA" && f.cultivo) f.avisos.push("ganadería: el cultivo no se usa");
    const campo = f.campo ? campos.find((c) => norm(c.nombre) === norm(f.campo)) : undefined;
    if (f.campo && !campo) f.errores.push(`el campo “${f.campo}” no existe: importalo primero en la planilla de Campos`);
    if (campo && f.lote && !campo.lotes.some((x) => norm(x.nombre) === norm(f.lote))) f.avisos.push(`lote nuevo en ${campo.nombre}: se crea`);
    if (f.uso === "AGRICULTURA" && f.cultivo && !cultivos.some((c) => norm(c.nombre) === norm(f.cultivo!))) f.avisos.push(`cultivo nuevo “${f.cultivo}”: se crea`);
    const k = [f.ciclo, norm(f.campo), norm(f.lote), f.uso, f.uso === "AGRICULTURA" ? norm(f.cultivo ?? "") : ""].join("|");
    if (vistos.has(k)) f.errores.push(`repetida: mismo lote, campaña y uso que la fila ${vistos.get(k)}`);
    else vistos.set(k, f.n);
  }
  // Por campo y campaña: lo usado no debería superar las hectáreas del campo (cada lote cuenta una vez)
  const porCampo = new Map<string, FilaLote[]>();
  for (const f of filas.filter((x) => !x.errores.length)) { const k = `${norm(f.campo)}|${f.ciclo}`; porCampo.set(k, [...(porCampo.get(k) ?? []), f]); }
  for (const grupo of porCampo.values()) {
    const campo = campos.find((c) => norm(c.nombre) === norm(grupo[0].campo));
    if (!campo?.superficieTotal) continue;
    const porLote = new Map<string, number>();
    for (const f of grupo) porLote.set(norm(f.lote), Math.max(porLote.get(norm(f.lote)) ?? 0, Number(f.hectareas)));
    const usadas = [...porLote.values()].reduce((a, x) => a + x, 0);
    if (usadas > Number(campo.superficieTotal) + 0.01) grupo[0].avisos.push(`en ${grupo[0].ciclo} los lotes de ${campo.nombre} suman ${usadas.toLocaleString("es-AR")} ha y el campo tiene ${Number(campo.superficieTotal).toLocaleString("es-AR")} ha`);
  }
}

function resumenLotes(filas: FilaLote[]) {
  const ok = filas.filter((f) => !f.errores.length);
  return [`${new Set(ok.map((f) => `${norm(f.campo)}|${norm(f.lote)}`)).size} lote(s)`, `${ok.filter((f) => f.uso === "AGRICULTURA").length} con cultivo`, `${ok.filter((f) => f.uso === "GANADERIA").length} con ganadería`, `${filas.length - ok.length} con errores`];
}

export interface ResultadoLotes { lotes: number; siembras: number; siembrasActualizadas: number; ganado: number; ganadoActualizado: number; cultivos: number; campanias: number }

export async function confirmarImportacionLotes(entrada: FilaLote[], usuarioId: number): Promise<{ ok: true; r: ResultadoLotes } | { ok: false; errores: string[] }> {
  const filas: FilaLote[] = entrada.map((f) => ({ ...f, errores: [], avisos: [] }));
  return prisma.$transaction(async (tx) => {
    await analizarLotes(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    const r: ResultadoLotes = { lotes: 0, siembras: 0, siembrasActualizadas: 0, ganado: 0, ganadoActualizado: 0, cultivos: 0, campanias: 0 };
    const campos = await tx.campo.findMany({ include: { lotes: true } });
    const cultivos = await tx.cultivo.findMany();
    const campanias = await tx.campania.findMany();
    // Superficie de un lote nuevo: la mayor de sus filas en el archivo (varias cosechas del mismo lote usan la misma tierra)
    const haLote = new Map<string, Decimal>();
    for (const f of filas) { const k = `${norm(f.campo)}|${norm(f.lote)}`; const h = new Decimal(f.hectareas!); haLote.set(k, Decimal.max(haLote.get(k) ?? 0, h)); }

    for (const f of filas) {
      const campo = campos.find((c) => norm(c.nombre) === norm(f.campo))!;
      let lote = campo.lotes.find((x) => norm(x.nombre) === norm(f.lote));
      if (!lote) {
        lote = await tx.lote.create({ data: { campoId: campo.id, nombre: f.lote, superficie: haLote.get(`${norm(f.campo)}|${norm(f.lote)}`)!.toString(), observaciones: f.observaciones } });
        campo.lotes.push(lote); r.lotes++;
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, despues: lote }, tx);
      } else if (lote.superficie === null) {
        lote = await tx.lote.update({ where: { id: lote.id }, data: { superficie: haLote.get(`${norm(f.campo)}|${norm(f.lote)}`)!.toString() } });
      }
      const ha = new Decimal(f.hectareas!);
      if (f.uso === "AGRICULTURA") {
        let cultivo = cultivos.find((c) => norm(c.nombre) === norm(f.cultivo!));
        if (!cultivo) { cultivo = await tx.cultivo.create({ data: { nombre: f.cultivo! } }); cultivos.push(cultivo); r.cultivos++; }
        // Campaña del cultivo en ese ciclo (ej. «Soja 2026/2027»), o la general del ciclo; si no hay, se crea
        let camp = campanias.find((c) => c.cultivoId === cultivo!.id && (c.ciclo === f.ciclo || c.nombre === `${cultivo!.nombre} ${f.ciclo}`))
          ?? campanias.find((c) => c.cultivoId === null && (c.ciclo === f.ciclo || c.nombre === f.ciclo));
        if (!camp) {
          camp = await tx.campania.create({ data: { nombre: `${cultivo.nombre} ${f.ciclo}`, ciclo: f.ciclo, cultivoId: cultivo.id, estado: "EN_CURSO" } });
          campanias.push(camp); r.campanias++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campanias", registroId: camp.id, despues: camp }, tx);
        }
        const existente = await tx.siembra.findFirst({ where: { campaniaId: camp.id, loteId: lote.id, cultivoId: cultivo.id } });
        if (existente) {
          if (!ha.eq(existente.superficieSembrada.toString()) || !existente.activo) {
            await tx.siembra.update({ where: { id: existente.id }, data: { superficieSembrada: ha.toString(), activo: true } });
            r.siembrasActualizadas++;
            await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "siembras", registroId: existente.id, antes: { superficieSembrada: existente.superficieSembrada, activo: existente.activo }, despues: { superficieSembrada: ha.toString(), activo: true } }, tx);
          }
        } else {
          const s = await tx.siembra.create({ data: { nombre: `${camp.nombre} · ${campo.nombre} · ${lote.nombre} · ${cultivo.nombre}`, campaniaId: camp.id, loteId: lote.id, cultivoId: cultivo.id, superficieSembrada: ha.toString(), estado: "SEMBRADA", observaciones: f.observaciones } });
          r.siembras++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "siembras", registroId: s.id, despues: s }, tx);
        }
      } else {
        // Ganadería: el lote se identifica por campaña (del inicio al fin del ciclo)
        const lim = limitesCiclo(f.ciclo)!;
        const existente = await tx.usoGanadero.findFirst({ where: { loteId: lote.id, activo: true, desde: lim.ini } });
        if (existente) {
          if (!ha.eq(existente.hectareas.toString()) || existente.hasta?.getTime() !== lim.fin.getTime()) {
            await tx.usoGanadero.update({ where: { id: existente.id }, data: { hectareas: ha.toString(), hasta: lim.fin } });
            r.ganadoActualizado++;
            await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, antes: { ganado: existente }, despues: { ganado: { hectareas: ha.toString(), hasta: lim.fin } } }, tx);
          }
        } else {
          const u = await tx.usoGanadero.create({ data: { loteId: lote.id, hectareas: ha.toString(), desde: lim.ini, hasta: lim.fin, usuarioId, observaciones: f.observaciones ?? `Campaña ${f.ciclo}` } });
          r.ganado++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: lote.id, despues: { ganado: u } }, tx);
        }
      }
    }
    return { ok: true as const, r };
  }, { timeout: 180000 });
}

// ───────────────────────── Exportación (mismo formato que la importación) ─────────────────────────

export const COLUMNAS_CAMPOS = ["Campo", "Ubicación", "Propietario", "Hectáreas totales", "Tenencia", "Inicio contrato", "Vencimiento contrato", "Forma del arrendamiento", "Moneda", "Valor por ha", "Grano", "Ingeniero agrónomo", "Observaciones"];
export const COLUMNAS_LOTES = ["Campaña", "Campo", "Lote", "Hectáreas", "Uso", "Cultivo", "Observaciones"];
const nTxt = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString().replace(".", ","));
const fTxt = (d: Date | null | undefined) => (d ? `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}` : "");
export const FORMA_TXT: Record<string, string> = { MONTO_HA: "Monto por ha", GRANO_HA: "Grano por ha", CARNE_HA: "Kilos de carne por ha", PCT_COSECHA: "% de cosecha" };

/** Campos activos en el formato de la planilla de campos (para completarla y volver a importarla). */
export async function exportarCampos(): Promise<string[][]> {
  const campos = await prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { agronomo: true, contratos: { where: { activo: true }, orderBy: { id: "asc" } } } });
  // FB-178: con un solo contrato van sus datos; con varios, se exportan vacíos (se cargan en la ficha del campo)
  return campos.map((c) => {
    const k = c.contratos.length === 1 ? c.contratos[0] : null;
    return [
      c.nombre, c.ubicacion ?? "", c.propietario ?? "", nTxt(c.superficieTotal), c.tenencia === "ALQUILADO" ? "Alquilado" : "Propio",
      fTxt(k?.inicio ?? c.inicioContrato), fTxt(k?.vencimiento ?? c.vencimientoContrato), k ? FORMA_TXT[k.forma] ?? "" : "",
      k?.forma === "MONTO_HA" ? (k.moneda === "USD" ? "USD" : k.moneda === "ARS" ? "Pesos" : "") : "",
      nTxt(k?.valorHa), k?.forma === "GRANO_HA" && k.grano ? NOMBRE_GRANO[k.grano as Grano] ?? "" : "",
      c.agronomo?.nombre ?? "", c.observaciones ?? "",
    ];
  });
}

/** Lotes por campaña (cultivos y ganadería) en el formato de la planilla de lotes. */
export async function exportarLotes(): Promise<string[][]> {
  const lotes = await prisma.lote.findMany({
    where: { activo: true, campo: { activo: true } }, orderBy: [{ campo: { nombre: "asc" } }, { nombre: "asc" }],
    include: { campo: true, siembras: { where: { activo: true }, include: { campania: true, cultivo: true } }, usosGanaderos: { where: { activo: true } } },
  });
  const filas: string[][] = [];
  const cicloDeCampania = (c: { ciclo: string | null; nombre: string }) => c.ciclo ?? /\d{4}\/\d{4}/.exec(c.nombre)?.[0] ?? "";
  for (const l of lotes) {
    for (const s of l.siembras) filas.push([cicloDeCampania(s.campania), l.campo.nombre, l.nombre, nTxt(s.superficieSembrada), "Agricultura", s.cultivo.nombre, s.observaciones ?? ""]);
    for (const u of l.usosGanaderos) {
      const y = u.desde.getUTCFullYear(), ciclo = u.desde.getUTCMonth() >= 5 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
      filas.push([ciclo, l.campo.nombre, l.nombre, nTxt(u.hectareas), "Ganadería", "", u.observaciones ?? ""]);
    }
  }
  return filas.sort((a, b) => b[0].localeCompare(a[0]) || a[1].localeCompare(b[1], "es") || a[2].localeCompare(b[2], "es", { numeric: true }));
}

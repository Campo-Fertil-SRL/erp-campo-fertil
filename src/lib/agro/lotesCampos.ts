// FB-162: lotes cargados por separado de los campos.
//  · Importar lotes (sin campaña): Lote | Campo (opcional, como figure en la planilla) | Hectáreas | Hectáreas productivas |
//    Observaciones. En la vista previa se elige a qué campo del sistema corresponde cada nombre de campo del archivo (o
//    cada lote), porque el nombre de la planilla puede no coincidir con el del campo. La confirmación vuelve a validar
//    todo y guarda en una sola transacción. Reimportar no duplica: completa lo que falte del lote.
//  · Pasar lotes a otro campo: corrige el campo de lotes ya cargados; sus siembras, labores, ganadería, viajes e
//    ingresos a planta lo siguen (la historia queda en el lote).
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { dec, leer, norm, MAX_FILAS_CAMPOS_LOTES } from "./importarCamposLotes";

type Matriz = string[][];
type Col = "lote" | "campo" | "hectareas" | "productivas" | "observaciones";
const SINONIMOS: [Col, RegExp][] = [
  ["lote", /^(lote|lotes|nombre (del )?lote|n(ro|umero)? (de )?lote)$/],
  ["campo", /^(campo|establecimiento|campo segun planilla)$/],
  ["productivas", /productiv|util/],
  ["hectareas", /^(hectareas|ha|has|superficie|sup)/],
  ["observaciones", /^(observ|nota|coment)/],
];
const NOMBRES: Record<Col, string> = { lote: "Lote", campo: "Campo", hectareas: "Hectáreas", productivas: "Hectáreas productivas", observaciones: "Observaciones" };

export interface FilaLoteSuelto {
  n: number; lote: string; campoArchivo: string; campoId: number | null; hectareas: string | null; productivas: string | null; observaciones: string | null;
  textos: Record<string, string>; errores: string[]; avisos: string[];
}
export interface PreviaLotesSueltos {
  columnas: { titulo: string; uso: string }[];
  filas: FilaLoteSuelto[];
  campos: { id: number; nombre: string }[];
  /** Cada nombre de campo del archivo (vacío = sin campo) con el campo del sistema que se propone. */
  equivalencias: { texto: string; campoId: number | null; lotes: number }[];
}

/** Campo del sistema que se propone para un nombre de la planilla: igual (sin mayúsculas ni acentos) o, si hay uno solo, el que lo contiene. */
export function proponerCampo(texto: string, campos: { id: number; nombre: string }[]): number | null {
  const t = norm(texto);
  if (!t) return null;
  const igual = campos.find((c) => norm(c.nombre) === t);
  if (igual) return igual.id;
  const parecidos = campos.filter((c) => { const n = norm(c.nombre); return n.length > 2 && (t.includes(n) || n.includes(t)); });
  return parecidos.length === 1 ? parecidos[0].id : null;
}

export async function prepararImportacionLotesSueltos(matriz: Matriz): Promise<PreviaLotesSueltos> {
  const l = leer(matriz, SINONIMOS, NOMBRES, ["lote"]);
  const campos = await prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } });
  const filas: FilaLoteSuelto[] = l.filas
    .filter(({ f }) => l.val(f, "lote"))
    .map(({ f, n }) => {
      const v = (c: Col) => l.val(f, c);
      return {
        n, lote: v("lote").slice(0, 60).toUpperCase(), campoArchivo: v("campo").slice(0, 120), campoId: proponerCampo(v("campo"), campos), hectareas: dec(v("hectareas")), productivas: dec(v("productivas")),
        observaciones: v("observaciones").slice(0, 500) || null, textos: Object.fromEntries((Object.keys(NOMBRES) as Col[]).map((c) => [c, v(c)])), errores: [], avisos: [],
      };
    });
  const primeras = new Map<string, FilaLoteSuelto>();
  for (const f of filas) if (!primeras.has(norm(f.campoArchivo))) primeras.set(norm(f.campoArchivo), f);
  const equivalencias = [...primeras.values()].map((f) => ({ texto: f.campoArchivo, campoId: f.campoId, lotes: filas.filter((x) => norm(x.campoArchivo) === norm(f.campoArchivo)).length }));
  await analizar(filas);
  return { columnas: l.usos, filas, campos, equivalencias };
}

async function analizar(filas: FilaLoteSuelto[], db: Tx | typeof prisma = prisma) {
  const campos = await db.campo.findMany({ select: { id: true, nombre: true, activo: true, lotes: { select: { nombre: true } } } });
  const vistos = new Map<string, number>();
  for (const f of filas) {
    f.errores = []; f.avisos = [];
    const t = f.textos;
    if (!f.lote) f.errores.push("falta el lote");
    if (f.hectareas === "NaN" || (f.hectareas !== null && Number(f.hectareas) <= 0)) f.errores.push(`hectáreas inválidas “${t.hectareas}”`);
    if (f.productivas === "NaN" || (f.productivas !== null && Number(f.productivas) < 0)) f.errores.push(`hectáreas productivas inválidas “${t.productivas}”`);
    if (f.productivas && f.hectareas && f.productivas !== "NaN" && f.hectareas !== "NaN" && Number(f.productivas) > Number(f.hectareas)) f.errores.push("las productivas superan las hectáreas del lote");
    const campo = f.campoId ? campos.find((c) => c.id === f.campoId && c.activo) : undefined;
    if (!f.campoId) f.errores.push("elegí a qué campo corresponde");
    else if (!campo) f.errores.push("el campo elegido no existe o está dado de baja");
    if (campo && f.lote) {
      const k = `${campo.id}|${norm(f.lote)}`;
      if (vistos.has(k)) f.errores.push(`repetido: mismo lote y campo que la fila ${vistos.get(k)}`);
      else vistos.set(k, f.n);
      if (campo.lotes.some((x) => norm(x.nombre) === norm(f.lote))) f.avisos.push(`ya existe en ${campo.nombre}: se completa con los datos del archivo`);
      const otros = campos.filter((c) => c.id !== campo.id && c.lotes.some((x) => norm(x.nombre) === norm(f.lote)));
      if (otros.length) f.avisos.push(`hay un lote con ese nombre en ${otros.map((c) => c.nombre).join(", ")}`);
    }
    if (f.hectareas === null) f.avisos.push("sin hectáreas: queda «a revisar»");
  }
}

export interface ResultadoLotesSueltos { creados: number; actualizados: number }

export async function confirmarImportacionLotesSueltos(entrada: FilaLoteSuelto[], usuarioId: number): Promise<{ ok: true; r: ResultadoLotesSueltos } | { ok: false; errores: string[] }> {
  if (entrada.length > MAX_FILAS_CAMPOS_LOTES) return { ok: false, errores: [`Máximo ${MAX_FILAS_CAMPOS_LOTES} filas`] };
  // Lo que llega de la pantalla no se da por bueno: tipos, números y largos se vuelven a controlar acá
  const numero = (v: unknown) => (v === null || v === undefined || v === "" ? null : typeof v === "string" && /^\d{1,9}(\.\d{1,4})?$/.test(v) ? v : "NaN");
  const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const filas: FilaLoteSuelto[] = entrada.map((f) => ({
    n: Number(f.n) || 0, lote: texto(f.lote, 60).toUpperCase(), campoArchivo: texto(f.campoArchivo, 120),
    campoId: Number.isInteger(Number(f.campoId)) && Number(f.campoId) > 0 ? Number(f.campoId) : null,
    hectareas: numero(f.hectareas), productivas: numero(f.productivas), observaciones: texto(f.observaciones, 500) || null,
    textos: { hectareas: texto(f.textos?.hectareas, 30), productivas: texto(f.textos?.productivas, 30) }, errores: [], avisos: [],
  }));
  return prisma.$transaction(async (tx) => {
    await analizar(filas, tx);
    const malas = filas.filter((f) => f.errores.length);
    if (malas.length) return { ok: false as const, errores: malas.map((f) => `Fila ${f.n}: ${f.errores.join("; ")}`) };
    const r: ResultadoLotesSueltos = { creados: 0, actualizados: 0 };
    const lotes = await tx.lote.findMany({ where: { campoId: { in: [...new Set(filas.map((f) => f.campoId!))] } } });
    for (const f of filas) {
      const existente = lotes.find((x) => x.campoId === f.campoId && norm(x.nombre) === norm(f.lote));
      if (existente) {
        // Solo completa lo vacío: no pisa lo ya cargado
        const data = {
          ...(f.hectareas && existente.superficie === null ? { superficie: f.hectareas } : {}),
          ...(f.productivas && existente.superficieProductiva === null ? { superficieProductiva: f.productivas } : {}),
          ...(f.observaciones && !existente.observaciones ? { observaciones: f.observaciones } : {}),
        };
        if (Object.keys(data).length) {
          const l = await tx.lote.update({ where: { id: existente.id }, data: { ...data, ...(data.superficie ? { revisar: false } : {}) } });
          r.actualizados++;
          await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: l.id, antes: existente, despues: l }, tx);
        }
      } else {
        const l = await tx.lote.create({ data: { campoId: f.campoId!, nombre: f.lote, superficie: f.hectareas, superficieProductiva: f.productivas, observaciones: f.observaciones ?? (f.campoArchivo ? `En la planilla: campo «${f.campoArchivo}»` : null), revisar: f.hectareas === null } });
        lotes.push(l); r.creados++;
        await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "lotes", registroId: l.id, despues: { ...l, campoEnPlanilla: f.campoArchivo || null } }, tx);
      }
    }
    return { ok: true as const, r };
  }, { timeout: 120000 });
}

/**
 * Pasa lotes a otro campo (corrige a qué campo pertenecen). No se puede si el campo destino ya tiene un lote con el
 * mismo nombre. Lo que guarda el campo junto con el lote (viajes e ingresos a planta) se actualiza; las siembras
 * renuevan su nombre. Todo junto y auditado.
 */
export async function moverLotes(loteIds: number[], campoId: number, usuarioId: number): Promise<{ ok: true; movidos: number } | { ok: false; mensaje: string }> {
  const ids = [...new Set(loteIds)];
  if (!ids.length) return { ok: false, mensaje: "Elegí al menos un lote" };
  return prisma.$transaction(async (tx) => {
    const destino = await tx.campo.findFirst({ where: { id: campoId, activo: true }, include: { lotes: { select: { id: true, nombre: true } } } });
    if (!destino) return { ok: false as const, mensaje: "Elegí el campo de destino" };
    const lotes = await tx.lote.findMany({ where: { id: { in: ids } }, include: { campo: { select: { nombre: true } } } });
    if (lotes.length !== ids.length) return { ok: false as const, mensaje: "Hay lotes inexistentes" };
    const aMover = lotes.filter((l) => l.campoId !== campoId);
    const nombres = new Map<string, string>();
    for (const l of aMover) {
      const k = norm(l.nombre);
      if (destino.lotes.some((x) => norm(x.nombre) === k)) return { ok: false as const, mensaje: `${destino.nombre} ya tiene un lote «${l.nombre}»: renombrá uno de los dos antes de pasarlo` };
      if (nombres.has(k)) return { ok: false as const, mensaje: `Elegiste dos lotes llamados «${l.nombre}» (de ${nombres.get(k)} y ${l.campo.nombre}): no pueden quedar en el mismo campo con el mismo nombre` };
      nombres.set(k, l.campo.nombre);
    }
    for (const l of aMover) {
      await tx.lote.update({ where: { id: l.id }, data: { campoId } });
      const viajes = await tx.viaje.updateMany({ where: { loteId: l.id }, data: { campoId } });
      const planta = await tx.ingresoPlanta.updateMany({ where: { loteId: l.id }, data: { campoId } });
      await tx.labor.updateMany({ where: { loteId: l.id }, data: { campoId } }); // FB-264
      const siembras = await tx.siembra.findMany({ where: { loteId: l.id }, include: { campania: { select: { nombre: true } }, cultivo: { select: { nombre: true } } } });
      for (const s of siembras) await tx.siembra.update({ where: { id: s.id }, data: { nombre: `${s.campania.nombre} · ${destino.nombre} · ${l.nombre} · ${s.cultivo.nombre}` } });
      await auditar({ usuarioId, operacion: "MOVER_LOTE", modulo: "lotes", registroId: l.id, antes: { campoId: l.campoId, campo: l.campo.nombre }, despues: { campoId, campo: destino.nombre, viajes: viajes.count, ingresosPlanta: planta.count, siembras: siembras.length } }, tx);
    }
    return { ok: true as const, movidos: aMover.length };
  });
}

/** FB-451: lo que tiene cargado un lote (cada cosa con su cantidad). Sin nada, se puede eliminar; si no, solo desactivar. */
export async function usoDeLote(id: number) {
  const [siembras, labores, ganado, viajes, ingresos, egresos] = await Promise.all([
    prisma.siembra.count({ where: { loteId: id } }),
    prisma.labor.count({ where: { loteId: id } }),
    prisma.usoGanadero.count({ where: { loteId: id } }),
    prisma.viaje.count({ where: { loteId: id } }),
    prisma.ingresoPlanta.count({ where: { loteId: id } }),
    prisma.egresoPlanta.count({ where: { loteId: id } }),
  ]);
  const usos = ([[siembras, "siembra(s)"], [labores, "labor(es)"], [ganado, "uso(s) ganadero(s)"], [viajes, "viaje(s)"], [ingresos, "ingreso(s) a planta"], [egresos, "egreso(s) de planta"]] as const).filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`);
  return { usos, libre: usos.length === 0 };
}

/** FB-451: elimina un lote que no tiene nada cargado (si tiene algo, solo se puede desactivar). */
export async function eliminarLote(id: number, usuarioId: number): Promise<{ ok: true; campoId: number } | { ok: false; error: string }> {
  const lote = await prisma.lote.findUnique({ where: { id } });
  if (!lote) return { ok: false, error: "Lote inexistente" };
  const { usos, libre } = await usoDeLote(id);
  if (!libre) return { ok: false, error: `El lote tiene cargado: ${usos.join(", ")}. Solo se puede desactivar.` };
  try {
    await prisma.$transaction(async (tx) => {
      await tx.lote.delete({ where: { id } });
      await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "lotes", registroId: id, antes: lote }, tx);
    });
  } catch {
    return { ok: false, error: "No se pudo eliminar: el lote tiene datos relacionados. Desactivalo." };
  }
  return { ok: true, campoId: lote.campoId };
}

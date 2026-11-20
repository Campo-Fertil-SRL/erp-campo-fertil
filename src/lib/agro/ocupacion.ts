// Uso del lote por período (FB-019): el destino de un lote cambia con el tiempo (ganado hasta enero y después soja,
// trigo y después soja de segunda). Cada cultivo ocupa el lote desde la siembra hasta que lo libera (fin de cosecha
// o fecha estimada) y cada período de ganado desde/hasta. En ningún momento lo ocupado puede superar el lote.
import { prisma } from "../db";
import { fecha as fmt, num } from "../formato";
import { auditar } from "../auditoria";

export interface Intervalo { ha: number; ini: Date; fin: Date | null; etiqueta: string; /** Cultivo sin fechas propias (ocupa toda la campaña «por las dudas»). */ sinFecha?: boolean; ganado?: boolean }
const DIA = 86400000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** Ciclo "2026/2027" → del 1/6/2026 al 1/6/2027 (fin exclusivo). */
export function limitesCiclo(ciclo: string | null | undefined): { ini: Date; fin: Date } | null {
  const m = /(\d{4})\/(\d{4})/.exec(ciclo ?? "");
  return m ? { ini: utc(Number(m[1]), 5, 1), fin: utc(Number(m[2]), 5, 1) } : null;
}

type SiembraParaIntervalo = {
  superficieSembrada: { toString(): string } | number | string; fechaSiembra: Date | null; fechaFin: Date | null; estado: string;
  campania: { ciclo: string | null; nombre: string; fechaInicio: Date | null; fechaFin: Date | null };
  cosechas?: { fecha: Date }[]; cultivo?: { nombre: string };
};

/**
 * Período en que una siembra ocupa el lote. Desde: fecha de siembra (o inicio de la campaña/ciclo).
 * Hasta (exclusivo): la fecha en que libera el lote; si está cosechada, la última cosecha; si no, el fin de la campaña/ciclo.
 */
export function intervaloSiembra(s: SiembraParaIntervalo): { ini: Date; fin: Date | null; sinFecha: boolean } {
  const ciclo = limitesCiclo(s.campania.ciclo ?? s.campania.nombre);
  const ini = s.fechaSiembra ?? s.campania.fechaInicio ?? ciclo?.ini ?? new Date(0);
  const ultimaCosecha = s.cosechas?.length ? new Date(Math.max(...s.cosechas.map((c) => c.fecha.getTime()))) : null;
  const terminada = ["COSECHADA", "CERRADA"].includes(s.estado);
  const fin = s.fechaFin ?? (terminada && ultimaCosecha ? ultimaCosecha : null) ?? s.campania.fechaFin ?? ciclo?.fin ?? null;
  return { ini, fin: fin && fin <= ini ? new Date(ini.getTime() + DIA) : fin, sinFecha: !s.fechaSiembra && !s.fechaFin && !ultimaCosecha };
}

const activo = (i: { ini: Date; fin: Date | null }, t: Date) => i.ini <= t && (i.fin === null || t < i.fin);

/** Momento de máxima ocupación dentro de [desde, hasta): cuántas ha y qué las ocupa. */
export function picoOcupacion(intervalos: Intervalo[], rango?: { desde: Date; hasta: Date | null }) {
  const puntos = [...new Set(intervalos.map((i) => i.ini.getTime()).concat(rango ? [rango.desde.getTime()] : []))]
    .map((t) => new Date(t))
    .filter((t) => !rango || (t >= rango.desde && (rango.hasta === null || t < rango.hasta)));
  let mejor = { ha: 0, fecha: null as Date | null, detalle: [] as Intervalo[] };
  for (const t of puntos) {
    const act = intervalos.filter((i) => activo(i, t));
    const ha = act.reduce((a, i) => a + i.ha, 0);
    if (ha > mejor.ha + 1e-9) mejor = { ha: Math.round(ha * 100) / 100, fecha: t, detalle: act };
  }
  return mejor;
}

/** Intervalos de todo lo que ocupa un lote (siembras activas y ganado vigente), opcionalmente sin uno que se está editando. */
export async function intervalosLote(loteId: number, excluir: { siembraId?: number; usoId?: number } = {}): Promise<Intervalo[]> {
  const [siembras, usos] = await Promise.all([
    prisma.siembra.findMany({ where: { loteId, activo: true, id: { not: excluir.siembraId ?? 0 } }, include: { campania: true, cultivo: true, cosechas: { where: { activo: true }, select: { fecha: true } } } }),
    prisma.usoGanadero.findMany({ where: { loteId, activo: true, id: { not: excluir.usoId ?? 0 } } }),
  ]);
  return [
    ...siembras.map((s) => ({ ha: Number(s.superficieSembrada), ...intervaloSiembra(s), etiqueta: `${s.cultivo.nombre} ${num(s.superficieSembrada)} ha` })),
    ...usos.map((u) => ({ ha: Number(u.hectareas), ini: u.desde, fin: u.hasta, etiqueta: `Ganado ${num(u.hectareas)} ha`, ganado: true })),
  ];
}

/**
 * Controla que lo nuevo entre en el lote en todo su período. Devuelve el error o null.
 * Si el lote no tiene superficie cargada no se controla (queda "para completar").
 */
export async function validarOcupacion(loteId: number, nuevo: Intervalo, excluir: { siembraId?: number; usoId?: number } = {}): Promise<string | null> {
  const lote = await prisma.lote.findUnique({ where: { id: loteId } });
  if (!lote || lote.superficie === null) return null;
  const sup = Number(lote.superficie);
  if (nuevo.ha > sup + 1e-9) return `No puede superar la superficie del lote (${num(sup)} ha)`;
  // Un cultivo sin fechas no se sabe cuándo ocupa el lote dentro de su campaña: no frena a los cultivos con fechas ni
  // lo frenan ellos (si no, colza y soja de primera de la misma campaña no se podrían fechar nunca: cada una choca con
  // la otra «sin fecha»). Los sin fechas sí se controlan entre ellos, y el ganado (que tiene sus fechas) siempre.
  const otros = (await intervalosLote(loteId, excluir)).filter((i) => i.ganado || !!i.sinFecha === !!nuevo.sinFecha);
  const pico = picoOcupacion([...otros, nuevo], { desde: nuevo.ini, hasta: nuevo.fin });
  if (pico.ha > sup + 1e-9) {
    const otros = pico.detalle.filter((i) => i !== nuevo).map((i) => i.etiqueta).join(" + ");
    return `El ${fmt(pico.fecha)} el lote tendría ${num(pico.ha)} ha ocupadas (${otros} + ${nuevo.etiqueta}) y tiene ${num(sup)} ha: en ese momento quedan ${num(Math.max(0, sup - (pico.ha - nuevo.ha)))} ha libres. Si lo anterior termina antes, cargá la fecha en que libera el lote (fin del ganado o de la cosecha) o ajustá las hectáreas.`;
  }
  return null;
}

/** Ocupación de un lote en una fecha (para la ficha): ha con cultivos, con ganado y libres. */
export function ocupacionEn(intervalos: Intervalo[], superficie: number | null, t: Date) {
  const act = intervalos.filter((i) => activo(i, t));
  const ganado = act.filter((i) => i.etiqueta.startsWith("Ganado")).reduce((a, i) => a + i.ha, 0);
  const cultivos = act.reduce((a, i) => a + i.ha, 0) - ganado;
  return { cultivos, ganado, libres: superficie === null ? null : superficie - cultivos - ganado };
}

// ───────── Ganado por período ─────────

export type ResultadoUso = { ok: true; id: number } | { ok: false; error: string };
const dia = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);

export async function registrarUsoGanadero(e: { loteId: number; hectareas: string; desde: string; hasta?: string; observaciones?: string; esDemo?: boolean }, usuarioId: number): Promise<ResultadoUso> {
  const ha = Number(String(e.hectareas).replace(",", "."));
  const desde = dia(e.desde), hasta = e.hasta ? dia(e.hasta) : null;
  if (!(ha > 0)) return { ok: false, error: "Indicá las hectáreas con ganado" };
  if (!desde) return { ok: false, error: "Indicá desde cuándo" };
  if (e.hasta && !hasta) return { ok: false, error: "Fecha de fin inválida" };
  if (hasta && hasta <= desde) return { ok: false, error: "La fecha de fin tiene que ser posterior al inicio" };
  const err = await validarOcupacion(e.loteId, { ha, ini: desde, fin: hasta, etiqueta: `Ganado ${num(ha)} ha` });
  if (err) return { ok: false, error: err };
  const u = await prisma.usoGanadero.create({ data: { loteId: e.loteId, hectareas: String(ha), desde, hasta, observaciones: e.observaciones?.trim() || null, esDemo: e.esDemo ?? false, usuarioId } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "lotes", registroId: e.loteId, despues: { ganado: u } });
  return { ok: true, id: u.id };
}

/** Cierra un período de ganado (el lote queda libre desde esa fecha) o lo anula si se cargó por error. */
export async function terminarUsoGanadero(id: number, hasta: string | null, usuarioId: number, anular = false) {
  const u = await prisma.usoGanadero.findUniqueOrThrow({ where: { id } });
  if (anular) {
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "lotes", registroId: u.loteId, antes: { ganado: u } });
    return prisma.usoGanadero.update({ where: { id }, data: { activo: false } });
  }
  const h = hasta ? dia(hasta) : null;
  if (!h) throw new Error("Indicá la fecha de fin");
  if (h <= u.desde) throw new Error("La fecha de fin tiene que ser posterior al inicio");
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "lotes", registroId: u.loteId, antes: { ganadoHasta: u.hasta }, despues: { ganadoHasta: h } });
  return prisma.usoGanadero.update({ where: { id }, data: { hasta: h } });
}

// ───────── Ocupación de campos y lotes a una fecha (reportes, FB-022) ─────────

export interface OcupacionLote {
  campoId: number; campo: string; lote: string; superficie: number | null;
  cultivos: { nombre: string; ha: number }[]; sembrado: number; ganado: number; disponible: number | null; liberaEl: Date | null;
}

/** Qué ocupa cada lote activo en una fecha: cultivos (siembras vigentes) y ganado; lo que queda disponible. */
export async function ocupacionLotes(fecha: Date, filtro: { campoId?: number; agronomoId?: number } = {}) {
  const campos = await prisma.campo.findMany({
    where: { activo: true, ...(filtro.campoId ? { id: filtro.campoId } : {}), ...(filtro.agronomoId ? { agronomoId: filtro.agronomoId } : {}) },
    orderBy: { nombre: "asc" },
    include: {
      agronomo: true,
      lotes: {
        where: { activo: true }, orderBy: { nombre: "asc" },
        include: {
          siembras: { where: { activo: true }, include: { campania: true, cultivo: true, cosechas: { where: { activo: true }, select: { fecha: true } } } },
          usosGanaderos: { where: { activo: true } },
        },
      },
    },
  });
  return campos.map((c) => ({
    campo: c,
    lotes: c.lotes.map((l): OcupacionLote => {
      const sup = l.superficie === null ? null : Number(l.superficie);
      const siembras = l.siembras.map((s) => ({ s, ...intervaloSiembra(s) })).filter((x) => activo(x, fecha));
      const usos = l.usosGanaderos.filter((u) => activo({ ini: u.desde, fin: u.hasta }, fecha));
      const sembrado = siembras.reduce((a, x) => a + Number(x.s.superficieSembrada), 0);
      const ganado = usos.reduce((a, u) => a + Number(u.hectareas), 0);
      const fines = [...siembras.map((x) => x.fin), ...usos.map((u) => u.hasta)].filter((d): d is Date => !!d);
      return {
        campoId: c.id, campo: c.nombre, lote: l.nombre, superficie: sup,
        cultivos: siembras.map((x) => ({ nombre: x.s.cultivo.nombre, ha: Number(x.s.superficieSembrada) })),
        sembrado, ganado, disponible: sup === null ? null : Math.round((sup - sembrado - ganado) * 100) / 100,
        liberaEl: fines.length ? new Date(Math.min(...fines.map((d) => d.getTime()))) : null,
      };
    }),
  }));
}

/**
 * FB-182: cambia las fechas de un cultivo (siembra y cuándo libera el lote) desde la pantalla de lotes y cultivos.
 * Vacío = sin fecha (se usa la de la campaña). Controla que el lote no quede ocupado de más en ningún momento.
 */
export async function cambiarFechasSiembra(siembraId: number, fechaSiembra: string, fechaFin: string, usuarioId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const f = (v: string) => (v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : undefined) : null);
  const ini = f(fechaSiembra), fin = f(fechaFin);
  if (ini === undefined || fin === undefined) return { ok: false, error: "Fecha inválida" };
  if (ini && fin && fin <= ini) return { ok: false, error: "La fecha de fin tiene que ser posterior a la de siembra" };
  const s = await prisma.siembra.findUnique({ where: { id: siembraId }, include: { campania: true, cultivo: true, cosechas: { where: { activo: true }, select: { fecha: true } } } });
  if (!s || !s.activo) return { ok: false, error: "Cultivo inexistente" };
  const intervalo = intervaloSiembra({ ...s, fechaSiembra: ini, fechaFin: fin });
  const err = await validarOcupacion(s.loteId, { ha: Number(s.superficieSembrada), ...intervalo, etiqueta: `${s.cultivo.nombre} ${num(s.superficieSembrada)} ha` }, { siembraId });
  if (err) return { ok: false, error: err };
  await prisma.siembra.update({ where: { id: siembraId }, data: { fechaSiembra: ini, fechaFin: fin } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "siembras", registroId: siembraId, antes: { fechaSiembra: s.fechaSiembra, fechaFin: s.fechaFin }, despues: { fechaSiembra: ini, fechaFin: fin } });
  return { ok: true };
}

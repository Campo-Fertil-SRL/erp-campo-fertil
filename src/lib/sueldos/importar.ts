// FB-350: importar el resumen de sueldos del contador (uno por empresa y mes: «Resumen_CF_11-2026.xlsx»,
// «Resumen_JN_11-26.xlsx»). Columnas: Legajo, Nombre, Fecha ing, CUIL, Gremio, Categ, Remunerativo, No Remun,
// Retenciones, Neto. Vista previa → confirmar (todo o nada; se vuelve a revisar contra la base al confirmar).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { cuitValido, normalizarCuit, parsearNumero } from "../validaciones";
import { areaPorGremio, esGremioChofer, periodoValido } from "./tipos";
import { calcularPlusLineas } from "./sueldos";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const COLUMNAS: Record<string, RegExp> = {
  legajo: /^(legajo|leg|nro legajo)$/,
  nombre: /^(nombre|apellido y nombre|nombre y apellido|empleado)$/,
  fechaIngreso: /^(f(e)?c(h)?a ing(reso)?|fecha de ingreso|ingreso)$/,
  cuil: /^(cuil|cuit|c u i l)$/,
  gremio: /^(gremio|convenio|sindicato)$/,
  categoria: /^(categ|categoria|cat)$/,
  remunerativo: /^(remunerativo|rem|remun|bruto)$/,
  noRemunerativo: /^(no remun|no remunerativo|no rem)$/,
  retenciones: /^(retenciones|reten|descuentos)$/,
  neto: /^(neto|neto a cobrar|neto a pagar)$/,
};
const OBLIGATORIAS = ["nombre", "cuil", "remunerativo", "noRemunerativo", "retenciones", "neto"];

/** Empresa (sigla) y mes desde el nombre del archivo: «Resumen_CF_11-2026» → { sigla: "CF", periodo: "2026-11" }. */
export function datosDelNombre(nombre: string): { sigla: string | null; periodo: string | null } {
  const base = nombre.replace(/\.[a-z]+$/i, "");
  const m = base.match(/(?:^|[^0-9])(\d{1,2})[-_. ](\d{4}|\d{2})(?:[^0-9]|$)/);
  const mes = m ? Number(m[1]) : 0, anio = m ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : 0;
  const periodo = mes >= 1 && mes <= 12 ? `${anio}-${String(mes).padStart(2, "0")}` : null;
  const s = base.match(/resumen[\s_-]+([a-z]{1,5})(?:[\s_-]|$)/i);
  return { sigla: s ? s[1].toUpperCase() : null, periodo };
}

/** Iniciales de una razón social (sin SRL, SA, «de»…), ordenadas: «Campo Fértil SRL» → "CF"; «Neifer Jorge» → "JN". */
const SOBRAN = new Set(["srl", "sa", "sas", "sh", "de", "del", "la", "y", "e", "ejemplo", "s", "r", "l"]);
export const inicialesEmpresa = (nombre: string) => norm(nombre).split(" ").filter((w) => w && !SOBRAN.has(w)).map((w) => w[0].toUpperCase()).sort().join("");
export async function empresaPorSigla(sigla: string | null) {
  if (!sigla) return null;
  const clave = sigla.toUpperCase().split("").sort().join("");
  const rs = await prisma.razonSocial.findMany({ where: { activo: true } });
  const ok = rs.filter((r) => inicialesEmpresa(r.nombre) === clave);
  return ok.length === 1 ? ok[0] : null;
}

const MESES_FECHA: Record<string, number> = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
/** «24-May-16», «2016-05-24» o «24/05/2016» → Date (o null). */
export function fechaIngreso(t: string): Date | null {
  const v = t.trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  m = v.match(/^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ](\d{2}|\d{4})$/i);
  if (m && MESES_FECHA[m[2].toLowerCase()]) { const a = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return new Date(Date.UTC(a > new Date().getUTCFullYear() + 1 ? a - 100 : a, MESES_FECHA[m[2].toLowerCase()] - 1, Number(m[1]))); }
  m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) { const a = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return new Date(Date.UTC(a, Number(m[2]) - 1, Number(m[1]))); }
  return null;
}
/** Importe de una celda: del Excel llega como número («1542826.59»); de un CSV, con coma decimal. */
const importe = (t: string) => { const v = t.trim(); if (!v) return new Decimal(0); if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v)) return new Decimal(v); const p = parsearNumero(v); return p && p !== "NaN" ? new Decimal(p) : null; };

export interface FilaSueldo {
  n: number;
  legajo: string; nombre: string; cuil: string; fechaIngreso: string | null; gremio: string | null; categoria: string | null;
  remunerativo: string; noRemunerativo: string; retenciones: string; neto: string;
  empleadoId: number | null; // ya cargado en esa empresa
  area: string; esChofer: boolean;
  errores: string[]; avisos: string[];
}
export interface PreviaSueldos {
  razonSocialId: number | null; empresa: string | null; periodo: string | null; archivo: string;
  faltantes: string[]; filas: FilaSueldo[];
  yaImportado: boolean; conPagos: number; // si ya estaba: se actualiza (los que tienen pagos se mantienen)
  totales: { remunerativo: string; noRemunerativo: string; retenciones: string; neto: string };
}

export async function prepararImportacionSueldos(matriz: string[][], o: { archivo: string; razonSocialId?: number | null; periodo?: string | null }): Promise<PreviaSueldos> {
  const det = datosDelNombre(o.archivo);
  const rs = o.razonSocialId ? await prisma.razonSocial.findUnique({ where: { id: o.razonSocialId } }) : await empresaPorSigla(det.sigla);
  const periodo = periodoValido(o.periodo) ? o.periodo : det.periodo;
  // Encabezado: la primera fila que tenga al menos el CUIL y el neto
  let ih = matriz.findIndex((f) => f.some((c) => COLUMNAS.cuil.test(norm(c))) && f.some((c) => COLUMNAS.neto.test(norm(c))));
  if (ih < 0) ih = 0;
  const enc = matriz[ih] ?? [];
  const col: Record<string, number> = {};
  enc.forEach((c, i) => { const k = Object.entries(COLUMNAS).find(([, re]) => re.test(norm(c)))?.[0]; if (k && col[k] === undefined) col[k] = i; });
  const faltantes = OBLIGATORIAS.filter((k) => col[k] === undefined);
  const g = (f: string[], k: string) => (col[k] === undefined ? "" : String(f[col[k]] ?? "").trim());
  const existentes = rs ? await prisma.empleado.findMany({ where: { razonSocialId: rs.id } }) : [];
  const filas: FilaSueldo[] = [];
  const vistos = new Map<string, number>();
  if (!faltantes.length) {
    matriz.slice(ih + 1).forEach((f, i) => {
      if (!f.some((c) => String(c ?? "").trim())) return;
      const nombre = g(f, "nombre").replace(/\s+/g, " ");
      // Fila de totales (sin CUIL ni nombre): se ignora
      if (!g(f, "cuil") && (!nombre || /^total/i.test(nombre))) return;
      const errores: string[] = [], avisos: string[] = [];
      const cuilTxt = g(f, "cuil").replace(/\D/g, "");
      if (!cuilTxt || !cuitValido(cuilTxt)) errores.push("CUIL inválido");
      const cuil = cuilTxt ? normalizarCuit(cuilTxt) : "";
      if (cuil && vistos.has(cuil)) errores.push(`CUIL repetido (fila ${vistos.get(cuil)})`); else if (cuil) vistos.set(cuil, i + ih + 2);
      if (!nombre) errores.push("Falta el nombre");
      const [rem, nor, ret, net] = ["remunerativo", "noRemunerativo", "retenciones", "neto"].map((k) => importe(g(f, k)));
      if (!rem || !nor || !ret || !net) errores.push("Importe inválido");
      else if (rem.add(nor).add(ret).sub(net).abs().gt(0.05)) avisos.push("El neto no es remunerativo + no remunerativo + retenciones");
      if (net && net.lt(0)) errores.push("Neto negativo");
      const gremio = g(f, "gremio").toUpperCase() || null;
      if (!gremio) avisos.push("Sin gremio: el Plus no se actualiza por convenio");
      const fi = g(f, "fechaIngreso");
      const emp = existentes.find((x) => x.cuil === cuil);
      filas.push({
        n: i + ih + 2, legajo: g(f, "legajo"), nombre, cuil, fechaIngreso: fi ? fechaIngreso(fi)?.toISOString().slice(0, 10) ?? null : null, gremio, categoria: g(f, "categoria").toUpperCase() || null,
        remunerativo: (rem ?? new Decimal(0)).toFixed(2), noRemunerativo: (nor ?? new Decimal(0)).toFixed(2), retenciones: (ret ?? new Decimal(0)).toFixed(2), neto: (net ?? new Decimal(0)).toFixed(2),
        empleadoId: emp?.id ?? null, area: emp?.area ?? areaPorGremio(gremio), esChofer: emp ? emp.esChofer : esGremioChofer(gremio), errores, avisos,
      });
    });
  }
  const per = rs && periodo ? await prisma.periodoSueldo.findUnique({ where: { razonSocialId_periodo: { razonSocialId: rs.id, periodo } }, include: { lineas: { include: { pagos: { where: { pago: { anulado: false } } } } } } }) : null;
  const sum = (k: "remunerativo" | "noRemunerativo" | "retenciones" | "neto") => filas.reduce((a, f) => a.add(f[k]), new Decimal(0)).toFixed(2);
  return {
    razonSocialId: rs?.id ?? null, empresa: rs?.nombre ?? null, periodo, archivo: o.archivo, faltantes, filas,
    yaImportado: !!per, conPagos: per?.lineas.filter((l) => l.pagos.length).length ?? 0,
    totales: { remunerativo: sum("remunerativo"), noRemunerativo: sum("noRemunerativo"), retenciones: sum("retenciones"), neto: sum("neto") },
  };
}

/**
 * Confirma la importación: crea o actualiza los empleados (sin tocar su área, banco ni si es chofer) y el mes de esa
 * empresa. Si el mes ya estaba importado se actualizan los importes; los empleados que ya no vienen en el archivo se
 * quitan del mes, salvo que tengan pagos (entonces no se confirma). El Plus se calcula para los que no lo tienen a mano.
 */
export async function confirmarImportacionSueldos(x: { razonSocialId: number; periodo: string; archivo: string; filas: FilaSueldo[] }, usuarioId: number): Promise<{ ok: true; periodoId: number; nuevos: number; actualizados: number } | { ok: false; error: string }> {
  if (!periodoValido(x.periodo)) return { ok: false, error: "Elegí el mes" };
  if (!x.filas.length) return { ok: false, error: "No hay filas para importar" };
  // Se vuelve a revisar todo (no se confía en la vista previa)
  for (const f of x.filas) {
    if (!f.cuil || !cuitValido(f.cuil)) return { ok: false, error: `Fila ${f.n}: CUIL inválido` };
    if (!f.nombre?.trim()) return { ok: false, error: `Fila ${f.n}: falta el nombre` };
    for (const k of ["remunerativo", "noRemunerativo", "retenciones", "neto"] as const) if (!/^-?\d+(\.\d{1,2})?$/.test(f[k])) return { ok: false, error: `Fila ${f.n}: importe inválido` };
  }
  if (new Set(x.filas.map((f) => normalizarCuit(f.cuil))).size !== x.filas.length) return { ok: false, error: "Hay CUIL repetidos en el archivo" };
  try {
    return await prisma.$transaction(async (tx) => {
      const rs = await tx.razonSocial.findFirst({ where: { id: x.razonSocialId, activo: true } });
      if (!rs) throw new Error("Empresa inválida");
      const per = await tx.periodoSueldo.upsert({ where: { razonSocialId_periodo: { razonSocialId: rs.id, periodo: x.periodo } }, create: { razonSocialId: rs.id, periodo: x.periodo, archivo: x.archivo.slice(0, 200), usuarioId }, update: { archivo: x.archivo.slice(0, 200), usuarioId } });
      let nuevos = 0, actualizados = 0;
      const ids: number[] = [];
      for (const f of x.filas) {
        const cuil = normalizarCuit(f.cuil), gremio = f.gremio?.toUpperCase() || null;
        const datos = { legajo: f.legajo?.trim() || null, nombre: f.nombre.trim().slice(0, 120), fechaIngreso: f.fechaIngreso ? new Date(`${f.fechaIngreso}T00:00:00Z`) : null, gremio, categoria: f.categoria || null };
        const ya = await tx.empleado.findUnique({ where: { razonSocialId_cuil: { razonSocialId: rs.id, cuil } } });
        const emp = ya
          ? await tx.empleado.update({ where: { id: ya.id }, data: { ...datos, activo: true } })
          : await tx.empleado.create({ data: { ...datos, razonSocialId: rs.id, cuil, area: areaPorGremio(gremio), esChofer: esGremioChofer(gremio) } });
        if (!ya) nuevos++;
        ids.push(emp.id);
        const montos = { gremio, categoria: f.categoria || null, remunerativo: f.remunerativo, noRemunerativo: f.noRemunerativo, retenciones: f.retenciones, neto: f.neto, soloBanco: emp.esChofer };
        const linea = await tx.sueldoEmpleado.findUnique({ where: { periodoId_empleadoId: { periodoId: per.id, empleadoId: emp.id } } });
        if (linea) { await tx.sueldoEmpleado.update({ where: { id: linea.id }, data: montos }); actualizados++; }
        else await tx.sueldoEmpleado.create({ data: { ...montos, periodoId: per.id, empleadoId: emp.id } });
      }
      // Los que ya no vienen en el archivo
      // (los que tienen pagos, aunque estén anulados, no se quitan: quedan en el historial)
      const sobran = await tx.sueldoEmpleado.findMany({ where: { periodoId: per.id, empleadoId: { notIn: ids } }, include: { empleado: true, pagos: { include: { pago: true } } } });
      const conPago = sobran.filter((l) => l.pagos.some((p) => !p.pago.anulado));
      if (conPago.length) throw new Error(`No vienen en el archivo pero ya tienen pagos en ese mes: ${conPago.map((l) => l.empleado.nombre).join(", ")}. Anulá esos pagos primero.`);
      const quitar = sobran.filter((l) => !l.pagos.length);
      if (quitar.length) await tx.sueldoEmpleado.deleteMany({ where: { id: { in: quitar.map((l) => l.id) } } });
      await calcularPlusLineas(tx, per.id, false);
      await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "sueldos", registroId: per.id, despues: { empresa: rs.nombre, periodo: x.periodo, archivo: x.archivo, empleados: x.filas.length, nuevos, actualizados, quitados: quitar.map((l) => l.empleado.nombre) } }, tx);
      return { ok: true as const, periodoId: per.id, nuevos, actualizados };
    }, { timeout: 120000 });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
export type { Tx };

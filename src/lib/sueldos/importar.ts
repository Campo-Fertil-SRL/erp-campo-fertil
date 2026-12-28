// FB-350: importar los sueldos de un mes de una empresa:
// - el resumen del contador en Excel («Resumen_CF_11-2026.xlsx»): Legajo, Nombre, Fecha ing, CUIL, Gremio, Categ,
//   Remunerativo, No Remun, Retenciones, Neto;
// - o los recibos en PDF («Recibos_CF_11-2026.pdf», un recibo por página), que además traen las contribuciones y el
//   costo total del empleador. La empresa sale del CUIT del recibo y el mes, del recibo.
// Vista previa → confirmar (todo o nada; al confirmar se vuelve a revisar contra la base).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { cuitValido, normalizarCuit, parsearNumero } from "../validaciones";
import { areaPorGremio, esGremioChofer, gremioPorCategoria, pareceFinal, pareceSac, periodoValido, tipoLiquidacionValido, type TipoLiquidacion } from "./tipos";
import { actualizarEquivalentes, agregarSueldosFijos, calcularPlusLineas, generarCargasChoferes, sinVariacionDe, sinVariacionPorRegla } from "./sueldos";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();

/** Empresa (sigla) y mes desde el nombre del archivo: «Resumen_CF_11-2026» / «Recibos_JN_11-26» → CF / JN y 2026-11. */
export function datosDelNombre(nombre: string): { sigla: string | null; periodo: string | null } {
  const base = nombre.replace(/\.[a-z]+$/i, "");
  const m = base.match(/(?:^|[^0-9])(\d{1,2})[-_. ](\d{4}|\d{2})(?:[^0-9]|$)/);
  const mes = m ? Number(m[1]) : 0, anio = m ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : 0;
  const periodo = mes >= 1 && mes <= 12 ? `${anio}-${String(mes).padStart(2, "0")}` : null;
  const s = base.match(/(?:resumen|recibos?)[\s_-]+([a-z]{1,5})(?:[\s_-]|$)/i);
  return { sigla: s ? s[1].toUpperCase() : null, periodo };
}

/** Iniciales de una razón social (sin SRL, SA, «de»…), ordenadas: «Campo Fértil SRL» → "CF"; «Neifer Jorge» → "JN". */
const SOBRAN = new Set(["srl", "sa", "sas", "sh", "de", "del", "la", "y", "e", "ejemplo", "s", "r", "l"]);
export const inicialesEmpresa = (nombre: string) => norm(nombre).replace(/\//g, " ").split(" ").filter((w) => w && !SOBRAN.has(w)).map((w) => w[0].toUpperCase()).sort().join("");
async function empresaDe(sigla: string | null, cuit: string | null) {
  const rs = await prisma.razonSocial.findMany({ where: { activo: true } });
  if (cuit) { const c = rs.find((r) => r.cuit && r.cuit.replace(/\D/g, "") === cuit); if (c) return c; }
  if (!sigla) return null;
  const clave = sigla.toUpperCase().split("").sort().join("");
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
/** Importe: del Excel llega como número («1542826.59»); de un CSV o PDF, con coma decimal («1.542.826,59»). */
const importe = (t: string) => { const v = t.trim().replace(/^\$\s*/, ""); if (!v) return new Decimal(0); if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v)) return new Decimal(v); const p = parsearNumero(v); return p && p !== "NaN" ? new Decimal(p) : null; };

/** Lo leído de cada empleado (del Excel o de un recibo), antes de revisarlo. */
interface Registro {
  n: number; legajo: string; nombre: string; cuil: string; fechaIngreso: string; gremio: string | null; categoria: string | null; banco: string | null;
  remunerativo: string; noRemunerativo: string; retenciones: string; neto: string; contribuciones: string | null; costoEmpleador: string | null;
  periodo?: string | null; // del recibo
}

export interface FilaSueldo {
  n: number;
  legajo: string; nombre: string; cuil: string; fechaIngreso: string | null; gremio: string | null; categoria: string | null; banco: string | null;
  remunerativo: string; noRemunerativo: string; retenciones: string; neto: string; contribuciones: string | null; costoEmpleador: string | null;
  empleadoId: number | null; // ya cargado en esa empresa
  area: string; esChofer: boolean;
  errores: string[]; avisos: string[];
}
/** FB-486: un empleado que se desvinculó en el mes (al subir el mensual). */
export interface Desvinculado { cuil?: string; empleadoId?: number }
export interface PreviaSueldos {
  origen: "EXCEL" | "PDF";
  razonSocialId: number | null; empresa: string | null; cuitEmpresa: string | null; periodo: string | null; archivo: string;
  /** FB-456: MENSUAL o SAC (aguinaldo aparte: queda como «DIC26 SAC», al lado de «DIC26») */
  tipo: TipoLiquidacion;
  faltantes: string[]; erroresArchivo: string[]; filas: FilaSueldo[];
  yaImportado: boolean; conPagos: number; // si ya estaba: se actualiza (los que tienen pagos se mantienen)
  /** FB-486: los demás empleados activos de la empresa (no vienen en el archivo), para marcar desvinculaciones */
  otrosActivos: { id: number; nombre: string; legajo: string | null }[];
  /** FB-493: en el mensual, los empleados a los que de entrada no se les aplica la variación del Plus del mes (vendedores sin la variación del convenio, o lo ya elegido si el mes estaba importado) */
  sinVariacion: number[];
  /** FB-486: en el mensual, los CUIL del archivo que ya están en la LF del mes (no vuelven a entrar en el mes) */
  enLf: string[];

  totales: { remunerativo: string; noRemunerativo: string; retenciones: string; neto: string; costoEmpleador: string | null };
}

// ───────────── Excel ─────────────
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

export async function prepararImportacionSueldos(matriz: string[][], o: { archivo: string; razonSocialId?: number | null; periodo?: string | null; tipo?: string | null }): Promise<PreviaSueldos> {
  let ih = matriz.findIndex((f) => f.some((c) => COLUMNAS.cuil.test(norm(c))) && f.some((c) => COLUMNAS.neto.test(norm(c))));
  if (ih < 0) ih = 0;
  const col: Record<string, number> = {};
  (matriz[ih] ?? []).forEach((c, i) => { const k = Object.entries(COLUMNAS).find(([, re]) => re.test(norm(c)))?.[0]; if (k && col[k] === undefined) col[k] = i; });
  const faltantes = OBLIGATORIAS.filter((k) => col[k] === undefined);
  const g = (f: string[], k: string) => (col[k] === undefined ? "" : String(f[col[k]] ?? "").trim());
  const registros: Registro[] = [];
  if (!faltantes.length) {
    matriz.slice(ih + 1).forEach((f, i) => {
      if (!f.some((c) => String(c ?? "").trim())) return;
      const nombre = g(f, "nombre").replace(/\s+/g, " ");
      if (!g(f, "cuil") && (!nombre || /^total/i.test(nombre))) return; // fila de totales
      registros.push({ n: i + ih + 2, legajo: g(f, "legajo"), nombre, cuil: g(f, "cuil"), fechaIngreso: g(f, "fechaIngreso"), gremio: g(f, "gremio").toUpperCase() || null, categoria: g(f, "categoria").toUpperCase() || null, banco: null,
        remunerativo: g(f, "remunerativo"), noRemunerativo: g(f, "noRemunerativo"), retenciones: g(f, "retenciones"), neto: g(f, "neto"), contribuciones: null, costoEmpleador: null });
    });
  }
  const nom = datosDelNombre(o.archivo);
  return armarPrevia("EXCEL", registros, { ...o, faltantes, sigla: nom.sigla, periodoArchivo: nom.periodo, cuit: null, erroresArchivo: [] });
}

// ───────────── PDF (recibos) ─────────────
/** Texto de cada página del PDF, en renglones (las partes de un renglón separadas por « | »). */
export async function renglonesPdf(datos: Uint8Array): Promise<string[][]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(datos);
  const paginas: string[][] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    const items = (tc.items as { str?: string; transform?: number[] }[]).filter((i) => i.str?.trim() && i.transform).map((i) => ({ x: i.transform![4], y: i.transform![5], s: i.str!.trim() }));
    const lineas: { y: number; items: typeof items }[] = [];
    for (const it of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = lineas.find((x) => Math.abs(x.y - it.y) < 2.5);
      if (l) l.items.push(it); else lineas.push({ y: it.y, items: [it] });
    }
    paginas.push(lineas.sort((a, b) => b.y - a.y).map((l) => l.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(" | ")));
  }
  return paginas;
}

const NUM = "-?[\\d.]+,\\d{2}";
/** Importe que sigue a la etiqueta; si la etiqueta está pero el casillero quedó vacío (importe en cero), "0,00". */
const montoTras = (txt: string, etiqueta: string) => {
  const m = txt.match(new RegExp(`${etiqueta}[ \\t|$]*(${NUM})?`, "i"));
  return m ? m[1] ?? "0,00" : null;
};

/** Datos de un recibo (una página). Devuelve null si la página no es un recibo. */
export function leerRecibo(renglones: string[]) {
  const txt = renglones.join("\n");
  if (!/SUELDO NETO/i.test(txt) || !/C\.U\.I\.L\./i.test(txt)) return null;
  const errores: string[] = [];
  const cuitEmpresa = txt.match(/C\.U\.I\.T\. EMPRESA:\s*\|?\s*(\d{2}-?\d{8}-?\d)/i)?.[1]?.replace(/\D/g, "") ?? null;
  // «Mensual | 11 | 2026 | APELLIDO NOMBRE | 00000001 | $ 1.235.833,53 | 7 años…»
  const iCab = renglones.findIndex((r) => /APELLIDO Y NOMBRE/i.test(r) && /LEGAJO/i.test(r));
  const cab = iCab >= 0 ? renglones[iCab + 1] ?? "" : "";
  const mc = cab.match(/^\s*[A-Za-zÁÉÍÓÚáéíóú.]+\s*\|\s*(\d{1,2})\s*\|\s*(\d{4})\s*\|\s*(.+?)\s*\|\s*(\d{3,})\s*\|/);
  if (!mc) errores.push("No se encontró mes, año, nombre y legajo");
  const periodo = mc && Number(mc[1]) >= 1 && Number(mc[1]) <= 12 ? `${mc[2]}-${mc[1].padStart(2, "0")}` : null;
  // «15/11/2019 | PEGR PEON GENERAL | 20-43680859-4 | Santander | /»
  const iIng = renglones.findIndex((r) => /FECHA DE ING/i.test(r) && /C\.U\.I\.L\./i.test(r));
  const ing = iIng >= 0 ? renglones[iIng + 1] ?? "" : "";
  const mi = ing.match(/^\s*(\d{2}\/\d{2}\/\d{4})?\s*\|?\s*(.*?)\s*\|?\s*(\d{2}-\d{8}-\d)\s*\|?\s*(.*)$/);
  if (!mi) errores.push("No se encontró el CUIL");
  const categoria = (mi?.[2] ?? "").replace(/\|/g, " ").replace(/\s+/g, " ").trim() || null;
  const banco = (mi?.[4] ?? "").split("|").map((x) => x.trim()).find((x) => x && x !== "/") ?? null;
  const rem = montoTras(txt, "(?<!No )Remunerativo:");
  const noRem = montoTras(txt, "No Remunerativo:"), desc = montoTras(txt, "Descuentos:"), neto = montoTras(txt, "SUELDO NETO");
  if (!rem || !noRem || !desc || !neto) errores.push("No se encontraron los importes (remunerativo, no remunerativo, descuentos y neto)");
  return {
    cuitEmpresa, periodo, errores,
    legajo: mc?.[4] ?? "", nombre: (mc?.[3] ?? "").replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim(), cuil: mi?.[3] ?? "", fechaIngreso: mi?.[1] ?? "",
    categoria: categoria ? categoria.split(" ")[0].toUpperCase() : null, banco,
    remunerativo: rem ?? "", noRemunerativo: noRem ?? "", descuentos: desc ?? "", neto: neto ?? "",
    contribuciones: montoTras(txt, "SUB TOTAL CONTRIBUCIONES EMPLEADOR"), costoEmpleador: montoTras(txt, "COSTO TOTAL EMPLEADOR"),
  };
}

export async function prepararImportacionRecibos(datos: Uint8Array, o: { archivo: string; razonSocialId?: number | null; periodo?: string | null; tipo?: string | null }): Promise<PreviaSueldos> {
  const paginas = await renglonesPdf(datos);
  const erroresArchivo: string[] = [];
  const registros: Registro[] = [];
  const cuits = new Set<string>(), periodos = new Set<string>();
  paginas.forEach((r, i) => {
    const x = leerRecibo(r);
    if (!x) { if (r.join("").trim()) erroresArchivo.push(`Página ${i + 1}: no parece un recibo de sueldo (se ignora)`); return; }
    if (x.errores.length) erroresArchivo.push(`Página ${i + 1}: ${x.errores.join("; ")}`);
    if (x.cuitEmpresa) cuits.add(x.cuitEmpresa);
    if (x.periodo) periodos.add(x.periodo);
    const d = importe(x.descuentos);
    registros.push({ n: i + 1, legajo: x.legajo, nombre: x.nombre, cuil: x.cuil, fechaIngreso: x.fechaIngreso, gremio: null, categoria: x.categoria, banco: x.banco,
      remunerativo: x.remunerativo, noRemunerativo: x.noRemunerativo, retenciones: d ? d.abs().neg().toString() : "x", neto: x.neto, contribuciones: x.contribuciones, costoEmpleador: x.costoEmpleador, periodo: x.periodo });
  });
  if (!paginas.some((r) => r.join("").trim())) erroresArchivo.push("El PDF no tiene texto (¿es una imagen escaneada?): no se puede leer");
  if (cuits.size > 1) erroresArchivo.push("El PDF tiene recibos de más de una empresa: subí un PDF por empresa");
  if (periodos.size > 1) erroresArchivo.push(`El PDF tiene recibos de más de un mes (${[...periodos].join(", ")}): subí un PDF por mes`);
  const nom = datosDelNombre(o.archivo);
  return armarPrevia("PDF", registros, { ...o, faltantes: [], sigla: nom.sigla, periodoArchivo: [...periodos][0] ?? nom.periodo, cuit: [...cuits][0] ?? null, erroresArchivo });
}

// ───────────── Revisión común ─────────────
async function armarPrevia(origen: "EXCEL" | "PDF", registros: Registro[], o: { archivo: string; razonSocialId?: number | null; periodo?: string | null; tipo?: string | null; faltantes: string[]; sigla: string | null; periodoArchivo: string | null; cuit: string | null; erroresArchivo: string[] }): Promise<PreviaSueldos> {
  const rs = o.razonSocialId ? await prisma.razonSocial.findUnique({ where: { id: o.razonSocialId } }) : await empresaDe(o.sigla, o.cuit);
  const periodo = periodoValido(o.periodo) ? o.periodo : o.periodoArchivo;
  // FB-456: el tipo elegido o, si no, según el nombre del archivo («SAC» o «aguinaldo»)
  const tipo = tipoLiquidacionValido(o.tipo) ? o.tipo : pareceSac(o.archivo) ? "SAC" : pareceFinal(o.archivo) ? "FINAL" : "MENSUAL"; // FB-485
  const erroresArchivo = [...o.erroresArchivo];
  if (rs && o.cuit && rs.cuit && rs.cuit.replace(/\D/g, "") !== o.cuit) erroresArchivo.push(`El CUIT de los recibos (${o.cuit}) no es el de ${rs.nombre} (${rs.cuit})`);
  const existentes = rs ? await prisma.empleado.findMany({ where: { razonSocialId: rs.id } }) : [];
  const vistos = new Map<string, number>();
  const filas: FilaSueldo[] = registros.map((r) => {
    const errores: string[] = [], avisos: string[] = [];
    const cuilTxt = r.cuil.replace(/\D/g, "");
    if (!cuilTxt || !cuitValido(cuilTxt)) errores.push("CUIL inválido");
    const cuil = cuilTxt ? normalizarCuit(cuilTxt) : "";
    if (cuil && vistos.has(cuil)) errores.push(`CUIL repetido (${origen === "PDF" ? "página" : "fila"} ${vistos.get(cuil)})`); else if (cuil) vistos.set(cuil, r.n);
    if (!r.nombre) errores.push("Falta el nombre");
    const [rem, nor, ret, net] = [r.remunerativo, r.noRemunerativo, r.retenciones, r.neto].map(importe);
    const [con, cos] = [r.contribuciones, r.costoEmpleador].map((v) => (v === null ? null : importe(v)));
    if (!rem || !nor || !ret || !net) errores.push("Importe inválido");
    else {
      if (rem.add(nor).add(ret).sub(net).abs().gt(0.05)) avisos.push("El neto no es remunerativo + no remunerativo − descuentos");
      if (con && cos && rem.add(nor).add(con).sub(cos).abs().gt(0.05)) avisos.push("El costo del empleador no es bruto + contribuciones");
    }
    if (net && net.lt(0)) errores.push("Neto negativo");
    if (r.periodo && periodo && r.periodo !== periodo) errores.push(`El recibo es de otro mes (${r.periodo})`);
    const emp = existentes.find((x) => x.cuil === cuil);
    const gremio = r.gremio ?? emp?.gremio ?? gremioPorCategoria(r.categoria);
    if (!gremio) avisos.push("Sin gremio");
    const fi = r.fechaIngreso ? fechaIngreso(r.fechaIngreso) : null;
    return {
      n: r.n, legajo: r.legajo, nombre: r.nombre, cuil, fechaIngreso: fi ? fi.toISOString().slice(0, 10) : null, gremio, categoria: r.categoria, banco: r.banco,
      remunerativo: (rem ?? new Decimal(0)).toFixed(2), noRemunerativo: (nor ?? new Decimal(0)).toFixed(2), retenciones: (ret ?? new Decimal(0)).toFixed(2), neto: (net ?? new Decimal(0)).toFixed(2),
      contribuciones: con ? con.toFixed(2) : null, costoEmpleador: cos ? cos.toFixed(2) : null,
      empleadoId: emp?.id ?? null, area: emp?.area ?? areaPorGremio(gremio), esChofer: emp ? emp.esChofer : esGremioChofer(gremio), errores, avisos,
    };
  });
  const lfLineas = rs && periodo && tipo === "MENSUAL" ? await prisma.sueldoEmpleado.findMany({ where: { periodoSueldo: { razonSocialId: rs.id, periodo, tipo: "FINAL" } }, select: { empleadoId: true } }) : [];
  const enLf = filas.filter((f) => f.empleadoId && lfLineas.some((l) => l.empleadoId === f.empleadoId));
  for (const f of enLf) f.avisos.push(`Desvinculado: va en la liquidación final (LF), no en el mes`);
  const per = rs && periodo ? await prisma.periodoSueldo.findUnique({ where: { razonSocialId_periodo_tipo: { razonSocialId: rs.id, periodo, tipo } }, include: { lineas: { include: { pagos: { where: { pago: { anulado: false } } } } } } }) : null;
  const sum = (k: "remunerativo" | "noRemunerativo" | "retenciones" | "neto") => filas.reduce((a, f) => a.add(f[k]), new Decimal(0)).toFixed(2);
  return {
    origen, razonSocialId: rs?.id ?? null, empresa: rs?.nombre ?? null, cuitEmpresa: o.cuit, periodo, tipo, archivo: o.archivo, faltantes: o.faltantes, erroresArchivo, filas,
    yaImportado: !!per, conPagos: per?.lineas.filter((l) => l.pagos.length).length ?? 0,
    enLf: enLf.map((f) => f.cuil),
    sinVariacion: tipo !== "MENSUAL" || !periodo ? [] : await (async () => {
      const pcts = await prisma.porcentajeConvenio.findMany({ where: { periodo } });
      return existentes.filter((e) => e.activo || filas.some((f) => f.empleadoId === e.id)).filter((e) => {
        const l = per?.lineas.find((x) => x.empleadoId === e.id);
        return sinVariacionDe({ sinVariacion: l?.sinVariacion ?? null }, e, pcts.find((p) => p.convenioId === e.convenioPlusId));
      }).map((e) => e.id);
    })(),
    otrosActivos: existentes.filter((e) => e.activo && !filas.some((f) => f.empleadoId === e.id)).map((e) => ({ id: e.id, nombre: e.nombre, legajo: e.legajo })).sort((a, b) => a.nombre.localeCompare(b.nombre)),
    totales: { remunerativo: sum("remunerativo"), noRemunerativo: sum("noRemunerativo"), retenciones: sum("retenciones"), neto: sum("neto"), costoEmpleador: filas.some((f) => f.costoEmpleador) ? filas.reduce((a, f) => a.add(f.costoEmpleador ?? 0), new Decimal(0)).toFixed(2) : null },
  };
}

/**
 * Confirma la importación: crea los empleados nuevos (FB-455: a los que ya están cargados no se les cambia nada de la
 * ficha) y el mes de esa empresa (FB-456: el SAC aparte queda como otra liquidación del mes, sin sueldos fijos; FB-478: con la mitad del Plus del mes). Si el mes ya estaba importado se actualizan los importes; los empleados que ya no
 * vienen se quitan del mes, salvo que tengan pagos (entonces no se confirma). Después: el Plus (los que no lo tienen
 * a mano) y las cargas sociales de los choferes a sus camiones.
 */
export async function confirmarImportacionSueldos(x: { razonSocialId: number; periodo: string; tipo?: string; archivo: string; cuitEmpresa?: string | null; filas: FilaSueldo[]; /** FB-486: en el mensual, los que se desvincularon en el mes (por CUIL o, si no vienen en el archivo, por id): no entran en el mes y quedan en la LF */ desvinculados?: Desvinculado[]; /** FB-493: a quiénes no se les aplica la variación del Plus del mes (la lista final; sin dato: según la regla) */ sinVariacion?: Desvinculado[] }, usuarioId: number): Promise<{ ok: true; periodoId: number; nuevos: number; actualizados: number; avisosCargas: string[]; /** FB-486 */ lfId?: number | null; desvinculados?: number; importados?: number } | { ok: false; error: string }> {
  if (!periodoValido(x.periodo)) return { ok: false, error: "Elegí el mes" };
  if (!x.filas.length) return { ok: false, error: "No hay filas para importar" };
  const dec2 = (v: string | null | undefined) => v === null || v === undefined || /^-?\d+(\.\d{1,2})?$/.test(v);
  for (const f of x.filas) {
    if (!f.cuil || !cuitValido(f.cuil)) return { ok: false, error: `Fila ${f.n}: CUIL inválido` };
    if (!f.nombre?.trim()) return { ok: false, error: `Fila ${f.n}: falta el nombre` };
    for (const k of ["remunerativo", "noRemunerativo", "retenciones", "neto"] as const) if (!f[k] || !dec2(f[k])) return { ok: false, error: `Fila ${f.n}: importe inválido` };
    if (!dec2(f.contribuciones) || !dec2(f.costoEmpleador)) return { ok: false, error: `Fila ${f.n}: importe inválido` };
  }
  if (new Set(x.filas.map((f) => normalizarCuit(f.cuil))).size !== x.filas.length) return { ok: false, error: "Hay CUIL repetidos en el archivo" };
  const cuitEmp = x.cuitEmpresa?.replace(/\D/g, "") || null;
  const tipo = tipoLiquidacionValido(x.tipo) ? x.tipo : "MENSUAL", sac = tipo === "SAC", final = tipo === "FINAL";
  // FB-486: desvinculaciones del mes (solo al importar el mensual)
  const desv = tipo === "MENSUAL" ? (x.desvinculados ?? []) : [];
  if (desv.some((dv) => !dv.cuil && !dv.empleadoId)) return { ok: false, error: "Desvinculación inválida" };
  const cuilsDesv = new Set(desv.filter((dv) => dv.cuil).map((dv) => normalizarCuit(dv.cuil!)));
  try {
    return await prisma.$transaction(async (tx) => {
      const rs = await tx.razonSocial.findFirst({ where: { id: x.razonSocialId, activo: true } });
      if (!rs) throw new Error("Empresa inválida");
      if (cuitEmp && rs.cuit && rs.cuit.replace(/\D/g, "") !== cuitEmp) throw new Error(`El CUIT de los recibos no es el de ${rs.nombre}`);
      // La empresa sin CUIT cargado toma el de los recibos (así los próximos se reconocen solos)
      if (cuitEmp && !rs.cuit && cuitValido(cuitEmp)) {
        await tx.razonSocial.update({ where: { id: rs.id }, data: { cuit: cuitEmp } });
        await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: rs.id, antes: { razonSocial: rs.nombre, cuit: null }, despues: { cuit: cuitEmp, origen: x.archivo } }, tx);
      }
      const per = await tx.periodoSueldo.upsert({ where: { razonSocialId_periodo_tipo: { razonSocialId: rs.id, periodo: x.periodo, tipo } }, create: { razonSocialId: rs.id, periodo: x.periodo, tipo, archivo: x.archivo.slice(0, 200), usuarioId }, update: { archivo: x.archivo.slice(0, 200), usuarioId } });
      let nuevos = 0, actualizados = 0;
      const ids: number[] = [];
      const desvIds = new Map<number, Desvinculado>(); // FB-486
      // FB-486: los que ya están en la LF del mes no vuelven a entrar en el mensual (al volver a subir el archivo)
      const enLf = new Set(tipo === "MENSUAL" ? (await tx.sueldoEmpleado.findMany({ where: { periodoSueldo: { razonSocialId: rs.id, periodo: x.periodo, tipo: "FINAL" } }, select: { empleadoId: true } })).map((l) => l.empleadoId) : []);
      for (const dv of desv.filter((v) => !v.cuil && v.empleadoId)) {
        const e = await tx.empleado.findFirst({ where: { id: dv.empleadoId!, razonSocialId: rs.id } });
        if (!e) throw new Error("Desvinculación: empleado inválido");
        desvIds.set(e.id, dv);
      }
      for (const f of x.filas) {
        const cuil = normalizarCuit(f.cuil), gremio = f.gremio?.toUpperCase() || null;
        const datos = { legajo: f.legajo?.trim() || null, nombre: f.nombre.trim().slice(0, 120), fechaIngreso: f.fechaIngreso ? new Date(`${f.fechaIngreso}T00:00:00Z`) : null, gremio, categoria: f.categoria || null };
        const ya = await tx.empleado.findUnique({ where: { razonSocialId_cuil: { razonSocialId: rs.id, cuil } } });
        // FB-455: el empleado que ya está cargado queda como está (su ficha no se toca); solo se crean los nuevos
        const emp = ya ?? await tx.empleado.create({ data: { ...datos, razonSocialId: rs.id, cuil, area: areaPorGremio(gremio), esChofer: esGremioChofer(gremio), banco: f.banco?.slice(0, 60) || null } });
        if (!ya) nuevos++;
        // FB-486: el desvinculado no entra en el mes: va a la LF
        if (cuilsDesv.has(cuil)) { desvIds.set(emp.id, desv.find((dv) => dv.cuil && normalizarCuit(dv.cuil) === cuil)!); continue; }
        if (enLf.has(emp.id)) continue;
        ids.push(emp.id);
        const montos = { sinRecibo: false, gremio, categoria: f.categoria || null, remunerativo: f.remunerativo, noRemunerativo: f.noRemunerativo, retenciones: f.retenciones, neto: f.neto, contribuciones: f.contribuciones, costoEmpleador: f.costoEmpleador, soloBanco: emp.esChofer };
        const linea = await tx.sueldoEmpleado.findUnique({ where: { periodoId_empleadoId: { periodoId: per.id, empleadoId: emp.id } } });
        if (linea) {
          // Del Excel no vienen las contribuciones: si ya estaban (de los recibos) se mantienen
          await tx.sueldoEmpleado.update({ where: { id: linea.id }, data: { ...montos, ...(f.contribuciones === null ? { contribuciones: linea.contribuciones, costoEmpleador: linea.costoEmpleador } : {}) } });
          actualizados++;
        } else await tx.sueldoEmpleado.create({ data: { ...montos, periodoId: per.id, empleadoId: emp.id } });
      }
      // FB-486: los desvinculados quedan de baja y en la liquidación final del mes («NOV26 LF»), pendiente del archivo del contador
      let lfId: number | null = null;
      if (desvIds.size) {
        const lf = await tx.periodoSueldo.upsert({ where: { razonSocialId_periodo_tipo: { razonSocialId: rs.id, periodo: x.periodo, tipo: "FINAL" } }, create: { razonSocialId: rs.id, periodo: x.periodo, tipo: "FINAL", usuarioId }, update: {} });
        lfId = lf.id;
        for (const empleadoId of desvIds.keys()) {
          const e = await tx.empleado.update({ where: { id: empleadoId }, data: { activo: false } });
          const ya = await tx.sueldoEmpleado.findUnique({ where: { periodoId_empleadoId: { periodoId: lf.id, empleadoId } } });
          if (!ya) await tx.sueldoEmpleado.create({ data: { periodoId: lf.id, empleadoId, sinRecibo: true, soloBanco: e.esChofer, remunerativo: 0, noRemunerativo: 0, retenciones: 0, neto: 0, gremio: e.gremio, categoria: e.categoria } });
        }
        await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: lf.id, despues: { desvinculados: [...desvIds.keys()], lf: lf.id } }, tx);
      }
      // FB-362: los sueldos fijos (sin recibo) de la empresa se agregan solos con el monto de la ficha
      if (!sac && !final) ids.push(...(await agregarSueldosFijos(tx, per.id, ids)));
      // Los que ya no vienen en el archivo (los que tienen pagos, aunque estén anulados, no se quitan: quedan en el historial)
      // FB-478: en el SAC, los renglones de solo Plus (sin recibo) los arma el SAC del Plus: no se quitan acá
      // FB-485: la final del mes junta las de varios empleados (un archivo por baja): no se quita a los que no vienen
      const sobran = final ? [] : await tx.sueldoEmpleado.findMany({ where: { periodoId: per.id, empleadoId: { notIn: ids }, ...(sac ? { sinRecibo: false } : {}) }, include: { empleado: true, pagos: { include: { pago: true } } } });
      const conPago = sobran.filter((l) => l.pagos.some((p) => !p.pago.anulado));
      if (conPago.length) throw new Error(`No vienen en el archivo pero ya tienen pagos en ese mes: ${conPago.map((l) => l.empleado.nombre).join(", ")}. Anulá esos pagos primero.`);
      const quitar = sobran.filter((l) => !l.pagos.length);
      if (quitar.length) {
        await tx.gastoFlota.deleteMany({ where: { sueldoEmpleadoId: { in: quitar.map((l) => l.id) } } });
        await tx.sueldoEmpleado.deleteMany({ where: { id: { in: quitar.map((l) => l.id) } } });
      }
      if (!sac && !final) await actualizarEquivalentes(tx, x.periodo); // FB-380
      if (final) {
        // FB-485: la liquidación final deja inactivos a los empleados del archivo
        const antes = await tx.empleado.findMany({ where: { id: { in: ids }, activo: true }, select: { id: true, nombre: true } });
        if (antes.length) {
          await tx.empleado.updateMany({ where: { id: { in: antes.map((e) => e.id) } }, data: { activo: false } });
          await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: per.id, antes: { activos: antes.map((e) => e.nombre) }, despues: { baja: antes.map((e) => e.nombre) } }, tx);
        }
      }
      // FB-493: la lista «sin variación» elegida al importar: se guarda solo lo que difiere de la regla del convenio
      if (tipo === "MENSUAL" && x.sinVariacion) {
        const elegidos = x.sinVariacion, pcts = await tx.porcentajeConvenio.findMany({ where: { periodo: x.periodo } });
        const lineas = await tx.sueldoEmpleado.findMany({ where: { periodoId: per.id }, include: { empleado: { select: { cuil: true, esVendedor: true, convenioPlusId: true } } } });
        for (const l of lineas) {
          const elegido = elegidos.some((v) => (v.empleadoId && v.empleadoId === l.empleadoId) || (v.cuil && normalizarCuit(v.cuil) === l.empleado.cuil));
          const valor = elegido === sinVariacionPorRegla(l.empleado, pcts.find((p) => p.convenioId === l.empleado.convenioPlusId)) ? null : elegido;
          if (l.sinVariacion !== valor) await tx.sueldoEmpleado.update({ where: { id: l.id }, data: { sinVariacion: valor } });
        }
      }
      await calcularPlusLineas(tx, per.id, false); // FB-478: en el SAC, la mitad del Plus del mes
      const avisosCargas = await generarCargasChoferes(tx, per.id);
      await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "sueldos", registroId: per.id, despues: { empresa: rs.nombre, periodo: x.periodo, tipo, archivo: x.archivo, empleados: x.filas.length, nuevos, actualizados, quitados: quitar.map((l) => l.empleado.nombre), avisosCargas } }, tx);
      return { ok: true as const, periodoId: per.id, nuevos, actualizados, avisosCargas, lfId, desvinculados: desvIds.size, importados: ids.length };
    }, { timeout: 120000 });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
export type { Tx };

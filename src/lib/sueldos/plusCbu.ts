// FB-361: carga masiva del Plus de un mes (por ejemplo septiembre, para que desde octubre se calcule con el %) y de los CBU.
// Planilla: Empresa | Legajo | CUIL | Nombre | CBU | Plus. Celda vacía = no se cambia. Todo o nada.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { d, numero } from "../finanzas/comun";
import { crearXlsx } from "../xlsx";
import { calcularPlusLineas } from "./sueldos";
import { inicialesEmpresa } from "./importar";
import { esGremioChofer, etiquetaPeriodo, nombreGremio, periodoValido } from "./tipos";

export const COLUMNAS_PLUS_CBU = ["Empresa", "Legajo", "CUIL", "Nombre", "Gremio", "CBU", "Plus"];


const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const siguiente = (p: string) => { const [a, m] = p.split("-").map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`; };

/** Planilla con los empleados activos (no choferes con Plus; los choferes van para el CBU) y lo que ya tienen cargado. */
export async function planillaPlusCbu(periodo: string) {
  const emps = await prisma.empleado.findMany({ where: { activo: true }, include: { razonSocial: true, sueldos: { where: { periodoSueldo: { periodo, tipo: "MENSUAL" } }, select: { plus: true } } }, orderBy: [{ razonSocialId: "asc" }, { legajo: "asc" }, { nombre: "asc" }] });
  const filas = emps.map((e) => {
    const plus = e.sueldos[0]?.plus ?? (e.plusBasePeriodo === periodo ? e.plusBase : null);
    return [e.razonSocial.nombre, e.legajo ?? "", e.cuil, e.nombre, e.gremio ?? "", e.cbu ?? "", e.esChofer || !e.cobraPlus ? "" : plus !== null && plus !== undefined ? Number(plus) : ""];
  });
  return crearXlsx([{ nombre: `Plus ${etiquetaPeriodo(periodo)} y CBU`, filas: [COLUMNAS_PLUS_CBU, ...filas], titulos: true, anchos: [26, 9, 15, 32, 18, 26, 14] }]);
}

type Resultado = { ok: true; plus: number; cbu: number; convenios: number; recalculados: number; omitidas: string[] } | { ok: false; error: string };

const VACIO = new Set(["", "-", "--", "—", "0"]);

/**
 * Lee la planilla y guarda el Plus del mes, los CBU y (si trae la columna Gremio) el convenio del Plus de cada uno según su gremio.
 * Acepta la planilla modelo o la base de datos de sueldos (Empresa, Legajo, Nombre, CUIL, Gremio, CBU, «PLUS SEPTIEMBRE…»).
 * Los empleados se buscan por CUIL; sin CUIL, por legajo o por nombre dentro de la empresa. Lo que no se puede cargar se
 * saltea y se informa (fila y motivo); el resto se guarda. Si el mes ya está importado, el Plus va a su línea (como cargado
 * a mano); si no, queda como Plus base en la ficha. Después recalcula el Plus del mes siguiente si ya está importado.
 */
export async function cargarPlusCbu(matriz: unknown[][], periodo: string, usuarioId: number): Promise<Resultado> {
  if (!periodoValido(periodo)) return { ok: false, error: "Elegí el mes del Plus" };
  const enc = (matriz[0] ?? []).map((c) => norm(String(c ?? "")));
  const col = (...n: string[]) => enc.findIndex((h) => n.some((x) => h === norm(x)));
  const cEmp = col("Empresa"), cCuil = col("CUIL"), cCbu = col("CBU"), cNom = col("Nombre"), cLeg = col("Legajo"), cGre = col("Gremio"); // FB-381: el convenio del Plus sale del gremio (la columna Sector se ignora)
  const cPlus = enc.findIndex((h) => h === "plus" || h.startsWith("plus "));
  if ((cCuil < 0 && cNom < 0) || (cCbu < 0 && cPlus < 0 && cGre < 0)) return { ok: false, error: `La planilla tiene que tener las columnas ${COLUMNAS_PLUS_CBU.join(", ")} (bajá la planilla modelo)` };
  const [rs, emps, convenios] = await Promise.all([prisma.razonSocial.findMany(), prisma.empleado.findMany(), prisma.convenioPlus.findMany()]);
  const omitidas: string[] = [];
  const cambios: { id: number; nombre: string; cbu?: string; plus?: string; gremio?: string }[] = [];
  matriz.slice(1).forEach((f, i) => {
    const n = i + 2;
    const txt = (c: number) => (c < 0 || f[c] === null || f[c] === undefined ? "" : String(f[c]).trim());
    const nombre = txt(cNom);
    const cuil = txt(cCuil).replace(/\D/g, "");
    if (!cuil && !nombre) return;
    const quien = nombre || cuil;
    const empTxt = txt(cEmp);
    const clave = /^[A-Za-z]{2,5}$/.test(empTxt) ? empTxt.toUpperCase().split("").sort().join("") : inicialesEmpresa(empTxt); // «CF» o «CAMPO FERTIL»
    const empresas = empTxt ? rs.filter((r) => norm(r.nombre) === norm(empTxt) || inicialesEmpresa(r.nombre) === clave) : rs;
    if (empTxt && !empresas.length) { omitidas.push(`Fila ${n} (${quien}): no se reconoce la empresa «${empTxt}»`); return; }
    const deEmpresa = emps.filter((e) => empresas.some((r) => r.id === e.razonSocialId));
    let cand = cuil ? deEmpresa.filter((e) => e.cuil === cuil) : [];
    if (!cand.length && txt(cLeg)) cand = deEmpresa.filter((e) => e.legajo === txt(cLeg) && (!nombre || norm(e.nombre) === norm(nombre)));
    if (!cand.length && nombre) cand = deEmpresa.filter((e) => norm(e.nombre) === norm(nombre));
    if (cand.length > 1) { omitidas.push(`Fila ${n} (${quien}): está en las dos empresas, completá la columna Empresa`); return; }
    if (!cand.length) { omitidas.push(`Fila ${n} (${quien}): no está cargado en el sistema (importá sus recibos o crealo como sueldo fijo)`); return; }
    const e = cand[0];
    if (cambios.some((x) => x.id === e.id)) { omitidas.push(`Fila ${n} (${e.nombre}): está repetido`); return; }
    const c: (typeof cambios)[number] = { id: e.id, nombre: e.nombre };
    const cbuTxt = txt(cCbu);
    if (cCbu >= 0 && !VACIO.has(cbuTxt)) {
      const cbu = cbuTxt.replace(/\D/g, "");
      if (typeof f[cCbu] === "number") omitidas.push(`Fila ${n} (${e.nombre}): el CBU está guardado como número (Excel le cambia los últimos dígitos): escribilo como texto`);
      else if (cbu.length !== 22) omitidas.push(`Fila ${n} (${e.nombre}): el CBU no tiene 22 dígitos`);
      else if (cbu !== e.cbu) c.cbu = cbu;
    }
    const plusTxt = txt(cPlus);
    if (cPlus >= 0 && !VACIO.has(plusTxt)) {
      const v = typeof f[cPlus] === "number" ? String(f[cPlus]) : numero(plusTxt);
      if (v === null || !Number.isFinite(Number(v)) || d(v).lt(0)) omitidas.push(`Fila ${n} (${e.nombre}): el Plus «${plusTxt}» no es un importe`);
      else if (e.esChofer) omitidas.push(`Fila ${n} (${e.nombre}): es chofer, no tiene Plus`);
      else if (!e.cobraPlus) omitidas.push(`Fila ${n} (${e.nombre}): no cobra Plus (se cambia en su ficha)`);
      else c.plus = d(v).toDecimalPlaces(2).toString();
    }
    const gremio = txt(cGre).toUpperCase();
    if (cGre >= 0 && gremio && !e.esChofer && !esGremioChofer(gremio)) c.gremio = gremio;
    if (c.cbu !== undefined || c.plus !== undefined || c.gremio !== undefined) cambios.push(c);
  });
  let recalculados = 0, conveniosCambiados = 0;
  await prisma.$transaction(async (tx) => {
    // FB-363: el convenio del Plus de cada uno es el de su gremio (se crea si no existe)
    const convenioDe = async (g: string) => {
      let cv = convenios.find((x) => norm(x.nombre) === norm(g) || norm(x.nombre) === norm(nombreGremio(g)));
      if (!cv) { cv = await tx.convenioPlus.create({ data: { nombre: g } }); convenios.push(cv); }
      return cv.id;
    };
    for (const c of cambios) {
      const e = emps.find((x) => x.id === c.id)!;
      const data: { cbu?: string; convenioPlusId?: number | null; gremio?: string } = {};
      if (c.cbu) data.cbu = c.cbu;
      if (c.gremio) {
        const cid = await convenioDe(c.gremio);
        if (cid !== e.convenioPlusId) { data.convenioPlusId = cid; conveniosCambiados++; }
        if (!e.gremio) data.gremio = c.gremio;
      }
      if (Object.keys(data).length) await tx.empleado.update({ where: { id: c.id }, data });
      if (c.plus !== undefined) {
        const linea = await tx.sueldoEmpleado.findFirst({ where: { empleadoId: c.id, periodoSueldo: { periodo, tipo: "MENSUAL" } } });
        if (linea) await tx.sueldoEmpleado.update({ where: { id: linea.id }, data: { plus: c.plus, plusManual: true } });
        else await tx.empleado.update({ where: { id: c.id }, data: { plusBase: c.plus, plusBasePeriodo: periodo } });
      }
    }
    // El mes siguiente, si ya está importado, se recalcula con el Plus y los convenios nuevos (salvo los cargados a mano)
    const sig = await tx.periodoSueldo.findMany({ where: { periodo: siguiente(periodo), tipo: "MENSUAL", lineas: { some: { empleadoId: { in: cambios.map((c) => c.id) } } } } });
    for (const p of sig) if (await calcularPlusLineas(tx, p.id, false)) recalculados++; // FB-489: los cerrados no
    await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "sueldos", despues: { plusCbu: periodo, cambios, omitidas } }, tx);
  });
  const plus = cambios.filter((c) => c.plus !== undefined).length, cbu = cambios.filter((c) => c.cbu).length;
  if (!plus && !cbu && !conveniosCambiados && omitidas.length) return { ok: false, error: `No se cargó nada. ${omitidas.slice(0, 20).join(" · ")}` };
  return { ok: true, plus, cbu, convenios: conveniosCambiados, recalculados, omitidas };
}

/**
 * FB-450: el Plus de un mes de UN empleado, a mano (sin planilla). Igual que la planilla: si ese mes está importado, va a
 * su renglón (queda como cargado a mano); si no, queda como su Plus base de ese mes. El mes siguiente, si ya está
 * importado, se recalcula con el % del convenio.
 */
export async function cargarPlusMes(empleadoId: number, periodo: string, monto: string, usuarioId: number): Promise<{ ok: true; recalculados: number } | { ok: false; error: string }> {
  if (!periodoValido(periodo)) return { ok: false, error: "Elegí el mes del Plus" };
  const n = numero(monto);
  if (n === null || d(n).lt(0) || d(n).decimalPlaces() > 2) return { ok: false, error: "Plus inválido" };
  const e = await prisma.empleado.findUnique({ where: { id: empleadoId } });
  if (!e) return { ok: false, error: "Empleado inexistente" };
  let recalculados = 0;
  await prisma.$transaction(async (tx) => {
    const linea = await tx.sueldoEmpleado.findFirst({ where: { empleadoId, periodoSueldo: { periodo, tipo: "MENSUAL" } } });
    if (linea) await tx.sueldoEmpleado.update({ where: { id: linea.id }, data: { plus: n, plusManual: true } });
    else await tx.empleado.update({ where: { id: empleadoId }, data: { plusBase: n, plusBasePeriodo: periodo } });
    const sig = await tx.periodoSueldo.findMany({ where: { periodo: siguiente(periodo), tipo: "MENSUAL", lineas: { some: { empleadoId } } } });
    for (const p of sig) if (await calcularPlusLineas(tx, p.id, false)) recalculados++; // FB-489: los cerrados no
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "sueldos", registroId: empleadoId, antes: { plusBase: e.plusBase, plusBasePeriodo: e.plusBasePeriodo, linea: linea ? { plus: linea.plus } : null } as never, despues: { plusMes: periodo, plus: n, enLinea: !!linea } }, tx);
  });
  return { ok: true, recalculados };
}

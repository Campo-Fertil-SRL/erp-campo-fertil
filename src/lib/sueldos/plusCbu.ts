// FB-361: carga masiva del Plus de un mes (por ejemplo septiembre, para que desde octubre se calcule con el %) y de los CBU.
// Planilla: Empresa | Legajo | CUIL | Nombre | CBU | Plus. Celda vacía = no se cambia. Todo o nada.
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { d, numero } from "../finanzas/comun";
import { crearXlsx } from "../xlsx";
import { calcularPlusLineas } from "./sueldos";
import { inicialesEmpresa } from "./importar";
import { etiquetaPeriodo, periodoValido } from "./tipos";

export const COLUMNAS_PLUS_CBU = ["Empresa", "Legajo", "CUIL", "Nombre", "CBU", "Plus"];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const siguiente = (p: string) => { const [a, m] = p.split("-").map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`; };

/** Planilla con los empleados activos (no choferes con Plus; los choferes van para el CBU) y lo que ya tienen cargado. */
export async function planillaPlusCbu(periodo: string) {
  const emps = await prisma.empleado.findMany({ where: { activo: true }, include: { razonSocial: true, sueldos: { where: { periodoSueldo: { periodo } }, select: { plus: true } } }, orderBy: [{ razonSocialId: "asc" }, { legajo: "asc" }, { nombre: "asc" }] });
  const filas = emps.map((e) => {
    const plus = e.sueldos[0]?.plus ?? (e.plusBasePeriodo === periodo ? e.plusBase : null);
    return [e.razonSocial.nombre, e.legajo ?? "", e.cuil, e.nombre, e.cbu ?? "", e.esChofer || !e.cobraPlus ? "" : plus !== null && plus !== undefined ? Number(plus) : ""];
  });
  return crearXlsx([{ nombre: `Plus ${etiquetaPeriodo(periodo)} y CBU`, filas: [COLUMNAS_PLUS_CBU, ...filas], titulos: true, anchos: [26, 9, 15, 32, 26, 14] }]);
}

type Resultado = { ok: true; plus: number; cbu: number; recalculados: number } | { ok: false; error: string };

/** Lee la planilla y guarda el Plus del mes y los CBU. Si el mes ya está importado, el Plus va a su línea (como cargado a mano);
 *  si no, queda como Plus base en la ficha. Después recalcula el Plus del mes siguiente si ya está importado. */
export async function cargarPlusCbu(matriz: unknown[][], periodo: string, usuarioId: number): Promise<Resultado> {
  if (!periodoValido(periodo)) return { ok: false, error: "Elegí el mes del Plus" };
  const enc = (matriz[0] ?? []).map((c) => norm(String(c ?? "")));
  const col = (n: string) => enc.indexOf(norm(n));
  const [cEmp, cCuil, cCbu, cPlus, cNom] = [col("Empresa"), col("CUIL"), col("CBU"), col("Plus"), col("Nombre")];
  if (cCuil < 0 || (cCbu < 0 && cPlus < 0)) return { ok: false, error: `La planilla tiene que tener las columnas ${COLUMNAS_PLUS_CBU.join(", ")} (bajá la planilla modelo)` };
  const [rs, emps] = await Promise.all([prisma.razonSocial.findMany(), prisma.empleado.findMany()]);
  const errores: string[] = [];
  const cambios: { id: number; nombre: string; cbu?: string; plus?: string }[] = [];
  matriz.slice(1).forEach((f, i) => {
    const n = i + 2;
    const txt = (c: number) => (c < 0 || f[c] === null || f[c] === undefined ? "" : String(f[c]).trim());
    const cuil = txt(cCuil).replace(/\D/g, "");
    if (!cuil && !txt(cCbu) && !txt(cPlus)) return;
    const empTxt = norm(txt(cEmp));
    const empresas = empTxt ? rs.filter((r) => norm(r.nombre) === empTxt || inicialesEmpresa(r.nombre) === txt(cEmp).toUpperCase()) : rs;
    const cand = emps.filter((e) => e.cuil === cuil && empresas.some((r) => r.id === e.razonSocialId));
    if (cand.length !== 1) { errores.push(`Fila ${n}: ${cand.length ? "el CUIL está en las dos empresas: completá la columna Empresa" : `no se encontró el empleado ${txt(cNom) || cuil}`}`); return; }
    const e = cand[0];
    const c: (typeof cambios)[number] = { id: e.id, nombre: e.nombre };
    if (cCbu >= 0 && txt(cCbu)) {
      if (typeof f[cCbu] === "number") { errores.push(`Fila ${n} (${e.nombre}): el CBU tiene que estar escrito como texto (como número Excel le cambia los últimos dígitos)`); return; }
      const cbu = txt(cCbu).replace(/\D/g, "");
      if (cbu.length !== 22) { errores.push(`Fila ${n} (${e.nombre}): el CBU tiene que tener 22 dígitos`); return; }
      if (cbu !== e.cbu) c.cbu = cbu;
    }
    if (cPlus >= 0 && txt(cPlus)) {
      const v = typeof f[cPlus] === "number" ? String(f[cPlus]) : numero(txt(cPlus));
      if (v === null || !Number.isFinite(Number(v)) || d(v).lt(0) || d(v).decimalPlaces() > 2) { errores.push(`Fila ${n} (${e.nombre}): Plus inválido`); return; }
      if (e.esChofer) { errores.push(`Fila ${n} (${e.nombre}): es chofer, no tiene Plus`); return; }
      if (!e.cobraPlus) { errores.push(`Fila ${n} (${e.nombre}): no cobra Plus (se cambia en su ficha)`); return; }
      c.plus = d(v).toString();
    }
    if (cambios.some((x) => x.id === e.id)) { errores.push(`Fila ${n} (${e.nombre}): está repetido`); return; }
    if (c.cbu !== undefined || c.plus !== undefined) cambios.push(c);
  });
  if (errores.length) return { ok: false, error: `No se cargó nada. ${errores.slice(0, 15).join(" · ")}${errores.length > 15 ? ` · y ${errores.length - 15} más` : ""}` };
  if (!cambios.length) return { ok: false, error: "La planilla no trae ningún CBU ni Plus nuevo" };
  let recalculados = 0;
  await prisma.$transaction(async (tx) => {
    for (const c of cambios) {
      if (c.cbu) await tx.empleado.update({ where: { id: c.id }, data: { cbu: c.cbu } });
      if (c.plus !== undefined) {
        const linea = await tx.sueldoEmpleado.findFirst({ where: { empleadoId: c.id, periodoSueldo: { periodo } } });
        if (linea) await tx.sueldoEmpleado.update({ where: { id: linea.id }, data: { plus: c.plus, plusManual: true } });
        else await tx.empleado.update({ where: { id: c.id }, data: { plusBase: c.plus, plusBasePeriodo: periodo } });
      }
    }
    // El mes siguiente, si ya está importado, se recalcula con el Plus nuevo (salvo los cargados a mano)
    const sig = await tx.periodoSueldo.findMany({ where: { periodo: siguiente(periodo), lineas: { some: { empleadoId: { in: cambios.filter((c) => c.plus !== undefined).map((c) => c.id) } } } } });
    for (const p of sig) { await calcularPlusLineas(tx, p.id, false); recalculados++; }
    await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "sueldos", despues: { plusCbu: periodo, cambios } }, tx);
  });
  return { ok: true, plus: cambios.filter((c) => c.plus !== undefined).length, cbu: cambios.filter((c) => c.cbu).length, recalculados };
}

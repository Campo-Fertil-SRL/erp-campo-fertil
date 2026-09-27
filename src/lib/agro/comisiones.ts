// Comisiones agrícolas por escalas de rendimiento. Se guarda una copia de la regla (snapshot):
// cambiar la regla después NO modifica comisiones ya calculadas.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearEscalas, porcentajeEscala } from "./calculos";
import { resultadoDeSiembra } from "./resultados";

export async function calcularComisionAgricola(siembraId: number, reglaId: number, usuarioId: number) {
  const r = await resultadoDeSiembra(siembraId);
  const regla = await prisma.reglaComisionAgricola.findFirst({ where: { id: reglaId, activo: true } });
  if (!regla) throw new Error("Regla inválida o inactiva");
  const s = r.siembra;
  if (regla.cultivoId && regla.cultivoId !== s.cultivoId) throw new Error("La regla es para otro cultivo");
  // Regla de un ingeniero agrónomo: solo para los campos a su cargo
  if (regla.agronomoId && regla.agronomoId !== s.lote.campo.agronomoId) throw new Error(`La regla es de ${regla.beneficiario} y el campo ${s.lote.campo.nombre} no está a su cargo`);
  const hoy = new Date();
  if (regla.vigenciaDesde > hoy || (regla.vigenciaHasta && regla.vigenciaHasta < hoy)) throw new Error("La regla no está vigente");
  if (r.toneladas.isZero() || !r.rendimiento.kgHa) throw new Error("La siembra todavía no tiene cosecha registrada");
  const { escalas, error } = parsearEscalas(regla.escalas);
  if (error) throw new Error(`Escalas de la regla inválidas: ${error}`);
  const kgHa = Number(r.rendimiento.kgHa);
  const porcentaje = porcentajeEscala(escalas, kgHa);
  if (porcentaje === null) throw new Error(`El rendimiento de ${kgHa} kg/ha no entra en ninguna escala de la regla`);
  const base = regla.base === "MARGEN" ? Decimal.max(new Decimal(r.resultado.margen.toString()), 0) : new Decimal(r.resultado.ingreso.toString());
  const importe = base.mul(porcentaje).div(100).toDecimalPlaces(2);
  return prisma.$transaction(async (tx) => {
    // Recalcular reemplaza la comisión anterior de la misma regla (la anterior queda ANULADA, no se borra).
    await tx.comisionAgricola.updateMany({ where: { siembraId, reglaId, estado: "CALCULADA" }, data: { estado: "ANULADA" } });
    if (await tx.comisionAgricola.count({ where: { siembraId, reglaId, estado: "APROBADA" } })) throw new Error("Ya hay una comisión APROBADA con esta regla para la siembra; anulala primero si hay que recalcular");
    const c = await tx.comisionAgricola.create({
      data: {
        siembraId, reglaId, beneficiario: regla.beneficiario, agronomoId: regla.agronomoId, reglaSnapshot: { nombre: regla.nombre, base: regla.base, escalas: regla.escalas, vigenciaDesde: regla.vigenciaDesde, vigenciaHasta: regla.vigenciaHasta },
        rendimientoKgHa: String(kgHa), baseTipo: regla.base, baseImporte: base.toDecimalPlaces(2).toString(), porcentaje: String(porcentaje), importe: importe.toString(), usuarioId,
      },
    });
    await auditar({ usuarioId, operacion: "CALCULAR", modulo: "comisiones_agricolas", registroId: c.id, despues: c }, tx);
    return c;
  });
}

export async function cambiarEstadoComision(id: number, estado: "APROBADA" | "ANULADA", usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const c = await tx.comisionAgricola.findUniqueOrThrow({ where: { id } });
    if (c.estado === "ANULADA") throw new Error("La comisión está anulada");
    if (c.estado === estado) return;
    await tx.comisionAgricola.update({ where: { id }, data: { estado } });
    await auditar({ usuarioId, operacion: estado === "APROBADA" ? "APROBAR" : "ANULAR", modulo: "comisiones_agricolas", registroId: id, antes: { estado: c.estado }, despues: { estado } }, tx);
  });
}

/**
 * Comisiones de los ingenieros agrónomos después de la cosecha (FB-017): para cada siembra con cosecha de un campo
 * con agrónomo asignado, aplica la regla vigente de ese agrónomo (la de su cultivo o, si no hay, la general).
 * No duplica: si ya hay una comisión calculada o aprobada con esa regla para la siembra, la saltea.
 */
export async function calcularComisionesAgronomos(usuarioId: number, filtro: { campaniaId?: number } = {}) {
  const hoy = new Date();
  const [siembras, reglas] = await Promise.all([
    prisma.siembra.findMany({
      where: { activo: true, lote: { campo: { agronomoId: { not: null } } }, cosechas: { some: { activo: true } }, ...(filtro.campaniaId ? { campaniaId: filtro.campaniaId } : {}) },
      include: { lote: { include: { campo: { include: { agronomo: true } } } }, cultivo: true, comisiones: { where: { estado: { in: ["CALCULADA", "APROBADA"] } } } },
      orderBy: { nombre: "asc" },
    }),
    prisma.reglaComisionAgricola.findMany({ where: { activo: true, agronomoId: { not: null }, vigenciaDesde: { lte: hoy }, OR: [{ vigenciaHasta: null }, { vigenciaHasta: { gte: hoy } }] } }),
  ]);
  const resultado = { calculadas: [] as { siembra: string; agronomo: string; importe: string }[], yaCalculadas: 0, sinRegla: [] as string[], errores: [] as string[] };
  for (const s of siembras) {
    const ag = s.lote.campo.agronomo!;
    const candidatas = reglas.filter((r) => r.agronomoId === ag.id && (!r.cultivoId || r.cultivoId === s.cultivoId));
    const regla = candidatas.find((r) => r.cultivoId === s.cultivoId) ?? candidatas[0];
    if (!regla) { resultado.sinRegla.push(`${s.nombre} (${ag.nombre})`); continue; }
    if (s.comisiones.some((c) => c.reglaId === regla.id)) { resultado.yaCalculadas++; continue; }
    try {
      const c = await calcularComisionAgricola(s.id, regla.id, usuarioId);
      resultado.calculadas.push({ siembra: s.nombre, agronomo: ag.nombre, importe: c.importe.toString() });
    } catch (e) {
      resultado.errores.push(`${s.nombre}: ${(e as Error).message}`);
    }
  }
  return resultado;
}

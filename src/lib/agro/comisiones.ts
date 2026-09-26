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
        siembraId, reglaId, beneficiario: regla.beneficiario, reglaSnapshot: { nombre: regla.nombre, base: regla.base, escalas: regla.escalas, vigenciaDesde: regla.vigenciaDesde, vigenciaHasta: regla.vigenciaHasta },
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

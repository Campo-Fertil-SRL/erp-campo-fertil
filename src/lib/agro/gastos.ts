// Gastos agrícolas: se cargan UNA vez y se distribuyen entre siembras (distribución guardada como snapshot).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { prorratear, type BaseProrrateo } from "./calculos";

export interface EntradaGasto {
  fecha: string;
  campaniaId: string;
  categoriaId: string;
  descripcion: string;
  proveedorId?: string;
  importe: string;
  clase: string;
  metodo: string;
  campoId?: string;
  siembraId?: string; // DIRECTO
  valores?: Record<string, string>; // siembraId → % (PORCENTAJE) o importe (MANUAL)
  razonSocialId?: string; // FB-179: a qué razón social se imputa (vacío = la predeterminada)
  esDemo?: boolean;
}

const ent = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** Siembras candidatas de la campaña (opcionalmente de un campo) con sus bases de distribución. */
export async function basesDistribucion(campaniaId: number, campoId: number | null) {
  const siembras = await prisma.siembra.findMany({
    where: { campaniaId, activo: true, ...(campoId ? { lote: { campoId } } : {}) },
    include: { cosechas: { where: { activo: true } } },
    orderBy: { nombre: "asc" },
  });
  return siembras.map((s) => ({
    siembraId: s.id,
    nombre: s.nombre,
    hectareas: s.superficieSembrada.toString(),
    toneladas: s.cosechas.reduce((a, c) => a.add(c.toneladas.toString()), new Decimal(0)).toString(),
  }));
}

export async function calcularDistribucion(x: EntradaGasto) {
  const campaniaId = ent(x.campaniaId);
  if (!campaniaId) throw new Error("Elegí la campaña");
  const imp = parsearNumero(x.importe);
  if (!imp || imp === "NaN" || Number(imp) <= 0) throw new Error("Importe inválido");
  const todas = await basesDistribucion(campaniaId, ent(x.campoId));
  let bases: (BaseProrrateo & { nombre: string })[];
  if (x.metodo === "DIRECTO") {
    const s = todas.find((b) => b.siembraId === ent(x.siembraId));
    if (!s) throw new Error("Elegí la siembra a la que corresponde el gasto directo");
    bases = [s];
  } else if (x.metodo === "PORCENTAJE" || x.metodo === "MANUAL") {
    bases = todas
      .filter((b) => (x.valores?.[b.siembraId] ?? "").trim() !== "")
      .map((b) => {
        const v = parsearNumero(x.valores![b.siembraId]);
        if (!v || v === "NaN") throw new Error(`Valor inválido para ${b.nombre}`);
        return { ...b, porcentaje: v, importe: v };
      });
  } else bases = todas;
  const reparto = prorratear(imp, x.metodo, bases);
  return { importe: imp, reparto: reparto.map((r) => ({ ...r, nombre: bases.find((b) => b.siembraId === r.siembraId)!.nombre })) };
}

export async function crearGasto(x: EntradaGasto, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) throw new Error("Fecha obligatoria");
    if (!x.descripcion.trim()) throw new Error("La descripción es obligatoria");
    if (!["DIRECTO", "INDIRECTO", "GENERAL"].includes(x.clase)) throw new Error("Clase de gasto inválida");
    const categoriaId = ent(x.categoriaId);
    if (!categoriaId || !(await prisma.categoriaGasto.findFirst({ where: { id: categoriaId, activo: true } }))) throw new Error("Categoría inválida");
    const razonSocialId = ent(x.razonSocialId);
    if (razonSocialId && !(await prisma.razonSocial.findFirst({ where: { id: razonSocialId, activo: true } }))) throw new Error("Razón social inválida");
    const { importe, reparto } = await calcularDistribucion(x);
    const id = await prisma.$transaction(async (tx) => {
      const g = await tx.gastoAgricola.create({
        data: {
          fecha: new Date(`${x.fecha}T00:00:00Z`), campaniaId: Number(x.campaniaId), categoriaId, descripcion: x.descripcion.trim().slice(0, 300),
          proveedorId: ent(x.proveedorId), importe, clase: x.clase, metodo: x.metodo, campoId: ent(x.campoId), razonSocialId, usuarioId, esDemo: x.esDemo ?? false,
          distribucion: { create: reparto.map((r) => ({ siembraId: r.siembraId, porcentaje: r.porcentaje.toString(), importe: r.importe.toString() })) },
        },
      });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "gastos_agricolas", registroId: g.id, despues: { ...g, distribucion: reparto.map((r) => ({ siembra: r.nombre, importe: r.importe.toString() })) } }, tx);
      return g.id;
    });
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function anularGastoAgricola(id: number, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const g = await tx.gastoAgricola.findUniqueOrThrow({ where: { id } });
    if (g.anulado) return;
    await tx.gastoAgricola.update({ where: { id }, data: { anulado: true } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "gastos_agricolas", registroId: id, antes: { anulado: false }, despues: { anulado: true } }, tx);
  });
}

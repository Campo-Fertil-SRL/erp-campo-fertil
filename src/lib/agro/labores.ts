// Labores: consumen insumos del stock (el costo sale del stock, nunca se carga a mano otra vez).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { consumirTx, devolverTx } from "./stock";

export interface LineaInsumo {
  articuloId: string;
  depositoId: string;
  cantidad?: string;
  dosisHa?: string; // alternativa: dosis por hectárea × hectáreas
}

export interface EntradaLabor {
  fecha: string;
  campaniaId: string;
  loteId: string;
  siembraId?: string;
  tipoLaborId: string;
  equipoId?: string;
  operador?: string;
  contratistaId?: string;
  hectareas: string;
  horas?: string;
  costoServicio?: string;
  combustibleLitros?: string;
  observaciones?: string;
  insumos: LineaInsumo[];
  esDemo?: boolean;
}

type Errores = Record<string, string>;
const num = (v: string | undefined) => {
  const p = parsearNumero(v ?? "");
  return p === null ? null : p === "NaN" ? NaN : Number(p);
};
const ent = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v) : null);

export async function crearLabor(x: EntradaLabor, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.fecha)) e.fecha = "Fecha obligatoria";
  const campaniaId = ent(x.campaniaId), loteId = ent(x.loteId), tipoLaborId = ent(x.tipoLaborId);
  if (!campaniaId) e.campaniaId = "Obligatorio";
  if (!loteId) e.loteId = "Obligatorio";
  if (!tipoLaborId) e.tipoLaborId = "Obligatorio";
  const ha = num(x.hectareas);
  if (ha === null || Number.isNaN(ha) || ha <= 0) e.hectareas = "Hectáreas inválidas";
  const horas = num(x.horas), costo = num(x.costoServicio), litros = num(x.combustibleLitros);
  if (Number.isNaN(horas) || (horas ?? 0) < 0) e.horas = "Inválido";
  if (Number.isNaN(costo) || (costo ?? 0) < 0) e.costoServicio = "Inválido";
  if (Number.isNaN(litros) || (litros ?? 0) < 0) e.combustibleLitros = "Inválido";
  const lineas: { articuloId: number; depositoId: number; cantidad: string }[] = [];
  x.insumos.forEach((l, i) => {
    if (!l.articuloId && !l.cantidad && !l.dosisHa) return;
    const art = ent(l.articuloId), dep = ent(l.depositoId);
    let cant = num(l.cantidad);
    const dosis = num(l.dosisHa);
    if ((cant === null || Number.isNaN(cant)) && dosis !== null && !Number.isNaN(dosis) && ha) cant = Number(new Decimal(dosis).mul(ha).toDecimalPlaces(3));
    if (!art || !dep || cant === null || Number.isNaN(cant) || cant <= 0) e[`insumo${i}`] = "Completá insumo, depósito y cantidad (o dosis por ha)";
    else lineas.push({ articuloId: art, depositoId: dep, cantidad: String(cant) });
  });
  if (Object.keys(e).length) return { ok: false, errores: e };

  try {
    const id = await prisma.$transaction(async (tx) => {
      const lote = await tx.lote.findFirst({ where: { id: loteId!, activo: true } });
      if (!lote) throw new Error("Lote inválido");
      if (!(await tx.campania.findFirst({ where: { id: campaniaId!, activo: true } }))) throw new Error("Campaña inválida");
      const siembraId = ent(x.siembraId);
      if (siembraId && !(await tx.siembra.findFirst({ where: { id: siembraId, loteId: loteId!, campaniaId: campaniaId! } }))) throw new Error("La siembra no corresponde al lote y campaña elegidos");
      const fecha = new Date(`${x.fecha}T00:00:00Z`);
      const labor = await tx.labor.create({
        data: {
          fecha, campaniaId: campaniaId!, loteId: loteId!, siembraId, tipoLaborId: tipoLaborId!, equipoId: ent(x.equipoId), operador: x.operador?.trim() || null,
          contratistaId: ent(x.contratistaId), hectareas: String(ha), horas: horas === null ? null : String(horas), costoServicio: String(costo ?? 0),
          combustibleLitros: litros === null ? null : String(litros), observaciones: x.observaciones?.trim() || null, usuarioId, esDemo: x.esDemo ?? false,
        },
      });
      let costoInsumos = new Decimal(0);
      for (const l of lineas) {
        const m = await consumirTx(tx, { ...l, fecha, laborId: labor.id, esDemo: x.esDemo }, usuarioId);
        costoInsumos = costoInsumos.add(m.costoTotal.toString());
      }
      const total = costoInsumos.add(costo ?? 0);
      await tx.labor.update({ where: { id: labor.id }, data: { costoInsumos: costoInsumos.toString(), costoTotal: total.toString() } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "labores", registroId: labor.id, despues: { ...labor, costoInsumos: costoInsumos.toString(), insumos: lineas } }, tx);
      return labor.id;
    });
    return { ok: true, id };
  } catch (err) {
    return { ok: false, errores: { _: (err as Error).message } };
  }
}

/** Anular una labor devuelve sus insumos al stock al mismo costo; la labor queda registrada como anulada. */
export async function anularLabor(id: number, usuarioId: number, motivo: string) {
  await prisma.$transaction(async (tx) => {
    const l = await tx.labor.findUniqueOrThrow({ where: { id }, include: { consumos: true } });
    if (l.anulada) throw new Error("La labor ya está anulada");
    for (const m of l.consumos.filter((c) => c.tipo === "CONSUMO")) await devolverTx(tx, m.id, usuarioId, `Anulación de labor #${id}: ${motivo}`);
    await tx.labor.update({ where: { id }, data: { anulada: true, observaciones: [l.observaciones, `ANULADA: ${motivo}`].filter(Boolean).join(" · ") } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "labores", registroId: id, antes: { anulada: false }, despues: { anulada: true, motivo } }, tx);
  });
}

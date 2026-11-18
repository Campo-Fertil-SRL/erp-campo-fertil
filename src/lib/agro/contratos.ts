// FB-178: contratos de arrendamiento de un campo (varios por campo: arrendadores, usos y razones sociales).
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { GRANOS, type Grano } from "../cotizaciones";

export interface EntradaContrato {
  razonSocialId?: string; arrendador?: string; uso?: string; hectareas?: string; forma?: string; moneda?: string; grano?: string;
  valorHa?: string; referencia?: string; inicio?: string; vencimiento?: string; observaciones?: string;
}
export type Errores = Record<string, string>;

const texto = (v: string | undefined, max: number) => (v ?? "").trim().slice(0, max) || null;
const fecha = (v: string | undefined, k: string, e: Errores) => {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { e[k] = "Fecha inválida"; return null; }
  return new Date(`${v}T00:00:00Z`);
};
const numero = (v: string | undefined, k: string, e: Errores, max: number) => {
  const p = parsearNumero(v ?? "");
  if (p === null) return null;
  if (p === "NaN" || Number(p) < 0 || Number(p) > max) { e[k] = "Número inválido"; return null; }
  return new Decimal(p);
};

/** Alta o edición de un contrato. Valida todo en el servidor (no confía en la pantalla). */
export async function guardarContrato(campoId: number, x: EntradaContrato, contratoId: number | null, usuarioId: number): Promise<{ ok: true; id: number } | { ok: false; errores: Errores }> {
  const e: Errores = {};
  const forma = x.forma ?? "";
  if (!["MONTO_HA", "GRANO_HA", "CARNE_HA", "PCT_COSECHA"].includes(forma)) e.forma = "Elegí la forma";
  const moneda = forma === "MONTO_HA" ? (["ARS", "USD"].includes(x.moneda ?? "") ? x.moneda! : (e.moneda = "Elegí la moneda", null)) : null;
  const grano = forma === "GRANO_HA" ? (GRANOS.includes(x.grano as Grano) ? x.grano! : (e.grano = "Elegí el grano", null)) : null;
  const valorHa = numero(x.valorHa, "valorHa", e, 1e9);
  if (valorHa === null && !e.valorHa) e.valorHa = forma === "PCT_COSECHA" ? "Cargá el % acordado" : "Cargá el valor por ha";
  if (forma === "PCT_COSECHA" && valorHa && valorHa.gt(100)) e.valorHa = "El % no puede pasar de 100";
  const hectareas = numero(x.hectareas, "hectareas", e, 1e6);
  const uso = ["TODOS", "AGRICOLA", "GANADERO"].includes(x.uso ?? "") ? x.uso! : "TODOS";
  const inicio = fecha(x.inicio, "inicio", e), vencimiento = fecha(x.vencimiento, "vencimiento", e);
  if (inicio && vencimiento && vencimiento < inicio) e.vencimiento = "Debe ser posterior al inicio";
  const rsId = x.razonSocialId && /^\d+$/.test(x.razonSocialId) ? Number(x.razonSocialId) : null;
  return prisma.$transaction(async (tx) => {
    const campo = await tx.campo.findUnique({ where: { id: campoId }, include: { contratos: { where: { activo: true } } } });
    if (!campo) return { ok: false as const, errores: { general: "Campo inexistente" } };
    const actual = contratoId ? campo.contratos.find((k) => k.id === contratoId) : null;
    if (contratoId && !actual) return { ok: false as const, errores: { general: "Contrato inexistente" } };
    if (rsId && !(await tx.razonSocial.findFirst({ where: { id: rsId, activo: true } }))) e.razonSocialId = "Razón social inválida";
    // Con más de un contrato, cada uno tiene que decir sus hectáreas; entre todos no pueden pasar las del campo
    const otros = campo.contratos.filter((k) => k.id !== contratoId);
    if (otros.length && hectareas === null) e.hectareas = "El campo tiene más de un contrato: cargá las hectáreas de este";
    if (otros.some((k) => k.hectareas === null)) e.hectareas = "Otro contrato del campo no tiene hectáreas: completalas primero";
    const suma = otros.reduce((a, k) => a.add(k.hectareas?.toString() ?? 0), hectareas ?? new Decimal(0));
    if (campo.superficieTotal !== null && suma.gt(campo.superficieTotal.toString())) e.hectareas = `Entre todos los contratos suman ${suma.toString()} ha y el campo tiene ${campo.superficieTotal.toString()} ha`;
    if (Object.keys(e).length) return { ok: false as const, errores: e };
    const data = {
      razonSocialId: rsId, arrendador: texto(x.arrendador, 120), uso, hectareas: hectareas?.toString() ?? null, forma, moneda, grano, valorHa: valorHa!.toString(),
      referencia: texto(x.referencia, 120), inicio, vencimiento, observaciones: texto(x.observaciones, 500), usuarioId,
    };
    const k = actual ? await tx.contratoArrendamiento.update({ where: { id: actual.id }, data }) : await tx.contratoArrendamiento.create({ data: { ...data, campoId } });
    await auditar({ usuarioId, operacion: actual ? "EDITAR" : "CREAR", modulo: "campos", registroId: campoId, antes: actual ? { contrato: actual } : undefined, despues: { contrato: k } }, tx);
    return { ok: true as const, id: k.id };
  });
}



/**
 * Importación de campos (planilla con forma y valor del arrendamiento): si el campo no tiene contratos crea uno de
 * «campo entero»; si tiene uno solo, le completa los datos; si tiene varios, no toca nada (se editan en la ficha).
 */
export async function contratoDesdePlanilla(tx: Tx, campoId: number, x: { forma?: string | null; moneda?: string | null; grano?: string | null; valorHa?: string | null; arrendador?: string | null; inicio?: string | null; vencimiento?: string | null }, usuarioId: number): Promise<string | null> {
  if (!x.forma && !x.valorHa) return null;
  const activos = await tx.contratoArrendamiento.findMany({ where: { campoId, activo: true } });
  if (activos.length > 1) return "el campo tiene varios contratos: el arrendamiento de la planilla no se aplicó (editalos en la ficha)";
  const f = (v?: string | null) => (v ? new Date(`${v}T00:00:00Z`) : undefined);
  const datos = {
    ...(x.forma ? { forma: x.forma, moneda: x.forma === "MONTO_HA" ? x.moneda ?? null : null, grano: x.forma === "GRANO_HA" ? x.grano ?? null : null } : {}),
    ...(x.valorHa ? { valorHa: x.valorHa } : {}), ...(x.inicio ? { inicio: f(x.inicio) } : {}), ...(x.vencimiento ? { vencimiento: f(x.vencimiento) } : {}),
  };
  if (activos.length === 1) {
    const k = await tx.contratoArrendamiento.update({ where: { id: activos[0].id }, data: datos });
    await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: campoId, antes: { contrato: activos[0] }, despues: { contrato: k } }, tx);
    return null;
  }
  if (!x.forma || !x.valorHa) return "falta la forma o el valor por ha: el contrato no se creó";
  const k = await tx.contratoArrendamiento.create({ data: { campoId, forma: x.forma, moneda: datos.moneda ?? null, grano: datos.grano ?? null, valorHa: x.valorHa, arrendador: x.arrendador ?? null, inicio: f(x.inicio) ?? null, vencimiento: f(x.vencimiento) ?? null, usuarioId } });
  await auditar({ usuarioId, operacion: "IMPORTAR", modulo: "campos", registroId: campoId, despues: { contrato: k } }, tx);
  return null;
}

/** Da de baja un contrato (los pagos ya registrados quedan). */
export async function quitarContrato(contratoId: number, usuarioId: number) {
  return prisma.$transaction(async (tx) => {
    const k = await tx.contratoArrendamiento.findUnique({ where: { id: contratoId } });
    if (!k || !k.activo) return { ok: false as const, error: "Contrato inexistente" };
    await tx.contratoArrendamiento.update({ where: { id: k.id }, data: { activo: false } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "campos", registroId: k.campoId, antes: { contrato: k }, despues: { activo: false } }, tx);
    return { ok: true as const, campoId: k.campoId };
  });
}

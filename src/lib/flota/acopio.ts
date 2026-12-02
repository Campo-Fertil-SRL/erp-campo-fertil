// FB-314: acopios (tanques) de combustible propios. Entra por litros con su precio (costo promedio ponderado, como el
// stock) y sale informando para qué se usó: un equipo o camioneta (queda como carga de combustible de ese equipo:
// suma a su consumo y a la rentabilidad de flota), un campo (queda como gasto agrícola de combustible del campo en la
// campaña) u otro uso (texto, con el dominio si es un vehículo que no está cargado). Las salidas van al costo promedio.
import { Decimal } from "decimal.js";
import { prisma, type Tx } from "../db";
import { auditar } from "../auditoria";
import { parsearNumero } from "../validaciones";
import { anularCarga, crearCarga } from "./combustible";
import { anularGastoAgricola, crearGasto } from "../agro/gastos";
import { cicloActual } from "../agro/importarCampos";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const num = (v?: string) => { const p = parsearNumero(v ?? ""); return p && p !== "NaN" ? new Decimal(p) : null; };
const id = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
const fechaDe = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null);

export async function crearAcopio(x: { nombre?: string; ubicacion?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!nombre) return { ok: false, error: "Escribí el nombre del acopio" };
  if (await prisma.acopioCombustible.findFirst({ where: { nombre: { equals: nombre, mode: "insensitive" } } })) return { ok: false, error: `Ya hay un acopio llamado «${nombre}»` };
  const a = await prisma.acopioCombustible.create({ data: { nombre, ubicacion: (x.ubicacion ?? "").trim().slice(0, 120) || null } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-${a.id}`, despues: a });
  return { ok: true, id: a.id };
}

/** Ingreso de litros (compra o recarga del tanque): recalcula el costo promedio. */
export async function ingresoAcopio(acopioId: number, x: { fecha?: string; litros?: string; precioLitro?: string; proveedorId?: string; comprobante?: string; observaciones?: string }, usuarioId: number): Promise<R> {
  const fecha = fechaDe(x.fecha), litros = num(x.litros), precio = num(x.precioLitro);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!litros || litros.lte(0) || litros.gt(1000000)) return { ok: false, error: "Litros inválidos" };
  if (!precio || precio.lte(0)) return { ok: false, error: "Precio por litro inválido" };
  await prisma.$transaction(async (tx) => {
    const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } });
    const antes = new Decimal(a.litros.toString()), costo = new Decimal(a.costoPromedio.toString());
    const saldo = antes.add(litros);
    const nuevoCosto = antes.lte(0) ? precio : antes.mul(costo).add(litros.mul(precio)).div(saldo);
    await tx.acopioCombustible.update({ where: { id: acopioId }, data: { litros: saldo.toString(), costoPromedio: nuevoCosto.toDecimalPlaces(4).toString() } });
    const m = await tx.movimientoAcopio.create({ data: { acopioId, fecha, tipo: "INGRESO", litros: litros.toString(), precioLitro: precio.toString(), importe: litros.mul(precio).toDecimalPlaces(2).toString(), saldoLitros: saldo.toString(), proveedorId: id(x.proveedorId), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: m }, tx);
  });
  return { ok: true };
}

export interface EntradaSalida {
  fecha?: string; litros?: string; destino?: string; // EQUIPO | CAMPO | OTRO
  equipoId?: string; choferId?: string; odometro?: string; campoId?: string; destinoTexto?: string; observaciones?: string;
}

/** Salida del acopio informando el destino; queda como costo donde corresponde (al costo promedio del acopio). */
export async function salidaAcopio(acopioId: number, x: EntradaSalida, usuarioId: number): Promise<R<{ aviso?: string }>> {
  const fecha = fechaDe(x.fecha), litros = num(x.litros);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!litros || litros.lte(0)) return { ok: false, error: "Litros inválidos" };
  const destino = x.destino === "EQUIPO" || x.destino === "CAMPO" || x.destino === "OTRO" ? x.destino : null;
  if (!destino) return { ok: false, error: "Indicá para qué se usó: equipo / camioneta, campo u otro" };
  const equipoId = destino === "EQUIPO" ? id(x.equipoId) : null, campoId = destino === "CAMPO" ? id(x.campoId) : null;
  const destinoTexto = destino === "OTRO" ? (x.destinoTexto ?? "").trim().slice(0, 120) : "";
  if (destino === "EQUIPO" && !equipoId) return { ok: false, error: "Elegí el equipo o la camioneta" };
  if (destino === "CAMPO" && !campoId) return { ok: false, error: "Elegí el campo" };
  if (destino === "OTRO" && !destinoTexto) return { ok: false, error: "Escribí para qué se usó (y el dominio, si es un vehículo)" };
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!a || !a.activo) return { ok: false, error: "Acopio inexistente o inactivo" };
  if (new Decimal(a.litros.toString()).lt(litros)) return { ok: false, error: `No alcanza: en el acopio hay ${Number(a.litros).toLocaleString("es-AR")} litros` };
  const costo = new Decimal(a.costoPromedio.toString());
  const precio = costo.gt(0) ? costo.toDecimalPlaces(2) : null;
  const dia = fecha.toISOString().slice(0, 10);
  // El costo donde corresponde (antes de mover el tanque; si después falla, se anula)
  let cargaId: number | null = null, gastoId: number | null = null, aviso: string | undefined;
  if (destino === "EQUIPO") {
    if (!precio) return { ok: false, error: "El acopio todavía no tiene costo (cargá un ingreso con precio)" };
    const c = await crearCarga({ fecha: dia, equipoId: String(equipoId), choferId: x.choferId, litros: litros.toString(), precioLitro: precio.toString(), odometro: x.odometro, tanqueLleno: false, comprobante: `Acopio ${a.nombre}`.slice(0, 40), observaciones: x.observaciones }, usuarioId);
    if (!c.ok) return { ok: false, error: Object.values(c.errores)[0] };
    cargaId = c.id;
  } else if (destino === "CAMPO" && precio) {
    const categoria = (await prisma.categoriaGasto.findFirst({ where: { nombre: { equals: "Combustible", mode: "insensitive" } } })) ?? (await prisma.categoriaGasto.create({ data: { nombre: "Combustible" } }));
    const g = await crearGasto({ fecha: dia, ciclo: cicloActual(fecha), categoriaId: String(categoria.id), descripcion: `Combustible del acopio ${a.nombre}: ${litros.toString()} l`, importe: litros.mul(precio).toDecimalPlaces(2).toString(), clase: "INDIRECTO", metodo: "HECTAREAS", campoId: String(campoId) }, usuarioId);
    if (g.ok) gastoId = g.id;
    else aviso = `No se cargó como gasto del campo (${g.error}); la salida quedó registrada igual.`;
  }
  try {
    await prisma.$transaction(async (tx) => {
      const ac = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } });
      const saldo = new Decimal(ac.litros.toString()).sub(litros);
      if (saldo.lt(0)) throw new Error(`No alcanza: en el acopio hay ${Number(ac.litros).toLocaleString("es-AR")} litros`);
      await tx.acopioCombustible.update({ where: { id: acopioId }, data: { litros: saldo.toString() } });
      const m = await tx.movimientoAcopio.create({ data: {
        acopioId, fecha, tipo: "SALIDA", litros: litros.neg().toString(), precioLitro: costo.toString(), importe: litros.mul(costo).neg().toDecimalPlaces(2).toString(), saldoLitros: saldo.toString(),
        destino, equipoId, campoId, destinoTexto: destinoTexto || null, cargaCombustibleId: cargaId, gastoAgricolaId: gastoId, observaciones: [x.observaciones?.trim(), aviso].filter(Boolean).join(" · ").slice(0, 500) || null, usuarioId,
      } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: m }, tx);
    });
  } catch (e) {
    if (cargaId) await anularCarga(cargaId, usuarioId);
    if (gastoId) await anularGastoAgricola(gastoId, usuarioId);
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true, aviso };
}

/** Ajuste por medición del tanque: el saldo pasa a ser lo medido (la diferencia, al costo promedio). */
export async function ajusteAcopio(acopioId: number, x: { fecha?: string; litrosMedidos?: string; motivo?: string }, usuarioId: number): Promise<R> {
  const fecha = fechaDe(x.fecha), medidos = num(x.litrosMedidos);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!medidos || medidos.lt(0)) return { ok: false, error: "Litros medidos inválidos" };
  if (!(x.motivo ?? "").trim()) return { ok: false, error: "Escribí el motivo del ajuste" };
  await prisma.$transaction(async (tx) => {
    const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } });
    const dif = medidos.sub(new Decimal(a.litros.toString()));
    if (dif.isZero()) return;
    await tx.acopioCombustible.update({ where: { id: acopioId }, data: { litros: medidos.toString() } });
    const m = await tx.movimientoAcopio.create({ data: { acopioId, fecha, tipo: "AJUSTE", litros: dif.toString(), precioLitro: a.costoPromedio, importe: dif.mul(new Decimal(a.costoPromedio.toString())).toDecimalPlaces(2).toString(), saldoLitros: medidos.toString(), observaciones: x.motivo!.trim().slice(0, 300), usuarioId } });
    await auditar({ usuarioId, operacion: "AJUSTE_STOCK", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: m }, tx);
  });
  return { ok: true };
}

/** Anula un movimiento: devuelve (o saca) los litros y anula la carga del equipo o el gasto del campo que generó. */
export async function anularMovimientoAcopio(movId: number, usuarioId: number): Promise<R<{ acopioId: number }>> {
  const m = await prisma.movimientoAcopio.findUnique({ where: { id: movId } });
  if (!m || m.anulado) return { ok: false, error: "El movimiento no existe o ya está anulado" };
  try {
    await prisma.$transaction(async (tx: Tx) => {
      const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: m.acopioId } });
      const saldo = new Decimal(a.litros.toString()).sub(new Decimal(m.litros.toString()));
      if (saldo.lt(0)) throw new Error("No se puede anular: el acopio quedaría con litros negativos (ya se usaron)");
      // Anular una salida devuelve los litros a su mismo costo; anular un ingreso los saca y recalcula el promedio
      let costo = new Decimal(a.costoPromedio.toString());
      if (m.tipo === "INGRESO") costo = saldo.gt(0) ? new Decimal(a.litros.toString()).mul(costo).sub(new Decimal(m.importe.toString())).div(saldo) : new Decimal(0);
      else if (m.tipo === "SALIDA" && saldo.gt(0)) costo = new Decimal(a.litros.toString()).mul(costo).add(new Decimal(m.importe.toString()).abs()).div(saldo);
      await tx.acopioCombustible.update({ where: { id: a.id }, data: { litros: saldo.toString(), costoPromedio: Decimal.max(costo, 0).toDecimalPlaces(4).toString() } });
      await tx.movimientoAcopio.update({ where: { id: movId }, data: { anulado: true } });
      await auditar({ usuarioId, operacion: "ANULAR", modulo: "combustible", registroId: `acopio-mov-${movId}`, antes: m }, tx);
    });
  } catch (e) { return { ok: false, error: (e as Error).message }; }
  if (m.cargaCombustibleId) await anularCarga(m.cargaCombustibleId, usuarioId);
  if (m.gastoAgricolaId) await anularGastoAgricola(m.gastoAgricolaId, usuarioId);
  return { ok: true, acopioId: m.acopioId };
}

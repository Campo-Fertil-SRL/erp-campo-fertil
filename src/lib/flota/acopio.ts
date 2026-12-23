// FB-314: acopios (tanques) de combustible propios. Entra por litros con su precio (costo promedio ponderado, como el
// stock) y sale informando para qué se usó: un equipo o camioneta (queda como carga de combustible de ese equipo:
// suma a su consumo y a la rentabilidad de flota), un campo (queda como gasto agrícola de combustible del campo en la
// campaña) u otro uso (texto, con el dominio si es un vehículo que no está cargado). Las salidas van al costo promedio.
// FB-322: un acopio puede ser una CISTERNA: se carga con una salida de otro acopio (que le da ingreso a la cisterna
// al mismo costo) y después informa su uso como cualquier acopio. En la pantalla ya no se ofrece «campo» como destino.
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

/** FB-431: si el acopio es de un proveedor, los movimientos sin proveedor elegido llevan el suyo. */
async function conProveedor<T extends { proveedorId?: string }>(acopioId: number, x: T): Promise<T> {
  if (x.proveedorId?.trim()) return x;
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId }, select: { id: true, nombre: true, proveedorId: true } });
  // FB-473: también el que se deduce (por el nombre del acopio o sus ingresos)
  const p = a ? await proveedorDelAcopio(a) : null;
  return p?.id ? { ...x, proveedorId: String(p.id) } : x;
}

/** FB-431: el proveedor del acopio (vacío: no es de un proveedor). */
export async function proveedorAcopio(acopioId: number, proveedorId: string, usuarioId: number): Promise<R> {
  const pid = id(proveedorId);
  if (pid && !(await prisma.proveedor.findUnique({ where: { id: pid } }))) return { ok: false, error: "Proveedor inválido" };
  const antes = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!antes) return { ok: false, error: "Acopio inexistente" };
  await prisma.acopioCombustible.update({ where: { id: acopioId }, data: { proveedorId: pid } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", registroId: `acopio-${acopioId}`, antes: { proveedorId: antes.proveedorId }, despues: { proveedorId: pid } });
  return { ok: true };
}

const normNombre = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * FB-473: el proveedor del acopio aunque no esté guardado: el que se llama como el acopio (LEVEAL → LEVEAL S A) o, si no
 * hay uno solo, el de todos sus ingresos. Así no se pide el proveedor en cada movimiento que informa el proveedor.
 */
export async function proveedorDelAcopio(a: { id: number; nombre: string; proveedorId: number | null }): Promise<{ id: number | null; deducido: boolean }> {
  if (a.proveedorId) return { id: a.proveedorId, deducido: false };
  const n = normNombre(a.nombre);
  if (n.length >= 4) {
    const provs = await prisma.proveedor.findMany({ where: { activo: true }, select: { id: true, razonSocial: true } });
    const iguales = provs.filter((p) => normNombre(p.razonSocial).startsWith(n));
    if (iguales.length === 1) return { id: iguales[0].id, deducido: true };
  }
  const ing = await prisma.movimientoAcopio.groupBy({ by: ["proveedorId"], where: { acopioId: a.id, tipo: "INGRESO", anulado: false, vinculadoId: null }, _count: { _all: true } });
  const con = ing.filter((g) => g.proveedorId !== null);
  if (con.length === 1 && !ing.some((g) => g.proveedorId === null)) return { id: con[0].proveedorId, deducido: true };
  return { id: null, deducido: false };
}

export async function crearAcopio(x: { nombre?: string; ubicacion?: string; tipo?: string; proveedorId?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!nombre) return { ok: false, error: "Escribí el nombre del acopio" };
  if (await prisma.acopioCombustible.findFirst({ where: { nombre: { equals: nombre, mode: "insensitive" } } })) return { ok: false, error: `Ya hay un acopio llamado «${nombre}»` };
  const a = await prisma.acopioCombustible.create({ data: { nombre, ubicacion: (x.ubicacion ?? "").trim().slice(0, 120) || null, tipo: x.tipo === "CISTERNA" ? "CISTERNA" : "TANQUE", proveedorId: id(x.proveedorId) } });
  await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-${a.id}`, despues: a });
  return { ok: true, id: a.id };
}

/** Ingreso de litros (compra o recarga del tanque): recalcula el costo promedio. */
export async function ingresoAcopio(acopioId: number, x: { fecha?: string; litros?: string; precioLitro?: string; proveedorId?: string; comprobante?: string; observaciones?: string; porCanje?: string }, usuarioId: number): Promise<R<{ id: number }>> {
  x = await conProveedor(acopioId, x); // FB-431
  const fecha = fechaDe(x.fecha), litros = num(x.litros), precio = num(x.precioLitro);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!litros || litros.lte(0) || litros.gt(1000000)) return { ok: false, error: "Litros inválidos" };
  if (!precio || precio.lte(0)) return { ok: false, error: "Precio por litro inválido" };
  // FB-379: carga a cuenta del canje de cereal (factura del proveedor): el proveedor es obligatorio
  const porCanje = x.porCanje === "1" || x.porCanje === "true";
  if (porCanje && !id(x.proveedorId)) return { ok: false, error: "Elegí el proveedor (la carga va a cuenta de su canje)" };
  let nuevoId = 0;
  await prisma.$transaction(async (tx) => {
    const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } });
    const antes = new Decimal(a.litros.toString()), costo = new Decimal(a.costoPromedio.toString());
    const saldo = antes.add(litros);
    const nuevoCosto = antes.lte(0) ? precio : antes.mul(costo).add(litros.mul(precio)).div(saldo);
    await tx.acopioCombustible.update({ where: { id: acopioId }, data: { litros: saldo.toString(), costoPromedio: nuevoCosto.toDecimalPlaces(4).toString() } });
    const m = await tx.movimientoAcopio.create({ data: { acopioId, fecha, tipo: "INGRESO", porCanje, litros: litros.toString(), precioLitro: precio.toString(), importe: litros.mul(precio).toDecimalPlaces(2).toString(), saldoLitros: saldo.toString(), proveedorId: id(x.proveedorId), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
    nuevoId = m.id;
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: m }, tx);
  });
  return { ok: true, id: nuevoId };
}

export interface EntradaSalida {
  fecha?: string; litros?: string; destino?: string; // EQUIPO | CISTERNA | OTRO (CAMPO: se mantiene por compatibilidad)
  cisternaId?: string;
  equipoId?: string; choferId?: string; odometro?: string;
  /** FB-337: el responsable de la movilidad (texto), cuando quien cargó no es un chofer cargado */
  responsable?: string; campoId?: string; destinoTexto?: string; observaciones?: string;
  /** FB-379: cargas del remito del proveedor (importadas): precio del remito, proveedor, remito y si va a cuenta del canje */
  precioLitro?: string; proveedorId?: string; comprobante?: string; porCanje?: string;
  /** FB-401/402: producto (GAS OIL = gasoil común, EURO) y N° de factura del proveedor (se puede asignar después) */
  producto?: string; factura?: string;
}

/** Salida del acopio informando el destino; queda como costo donde corresponde (al costo promedio del acopio). */
export async function salidaAcopio(acopioId: number, x: EntradaSalida, usuarioId: number): Promise<R<{ aviso?: string }>> {
  x = await conProveedor(acopioId, x); // FB-431
  const fecha = fechaDe(x.fecha), litros = num(x.litros);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!litros || litros.lte(0)) return { ok: false, error: "Litros inválidos" };
  const destino = x.destino === "EQUIPO" || x.destino === "CAMPO" || x.destino === "OTRO" || x.destino === "CISTERNA" ? x.destino : null;
  if (!destino) return { ok: false, error: "Indicá para qué se usó: equipo / camioneta, cisterna u otro" };
  const cisternaId = destino === "CISTERNA" ? id(x.cisternaId) : null;
  if (destino === "CISTERNA") {
    if (!cisternaId) return { ok: false, error: "Elegí la cisterna" };
    if (cisternaId === acopioId) return { ok: false, error: "La cisterna tiene que ser otra" };
    const c = await prisma.acopioCombustible.findUnique({ where: { id: cisternaId } });
    if (!c || !c.activo || c.tipo !== "CISTERNA") return { ok: false, error: "Cisterna inválida" };
  }
  const equipoId = destino === "EQUIPO" ? id(x.equipoId) : null, campoId = destino === "CAMPO" ? id(x.campoId) : null;
  const destinoTexto = destino === "OTRO" ? (x.destinoTexto ?? "").trim().slice(0, 120) : "";
  if (destino === "EQUIPO" && !equipoId) return { ok: false, error: "Elegí el equipo o la camioneta" };
  if (destino === "CAMPO" && !campoId) return { ok: false, error: "Elegí el campo" };
  // FB-374: en «Otro», el detalle (y el dominio) es opcional
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!a || !a.activo) return { ok: false, error: "Acopio inexistente o inactivo" };
  const responsable = (x.responsable ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const obs = [responsable ? `Responsable: ${responsable}` : "", x.observaciones?.trim() ?? ""].filter(Boolean).join(" · ");
  if (new Decimal(a.litros.toString()).lt(litros)) return { ok: false, error: `No alcanza: en el acopio hay ${Number(a.litros).toLocaleString("es-AR")} litros` };
  // FB-379: con el precio del remito (si viene) en vez del costo promedio del acopio
  const precioRemito = x.precioLitro?.trim() ? num(x.precioLitro) : null;
  if (x.precioLitro?.trim() && (!precioRemito || precioRemito.lte(0))) return { ok: false, error: "Precio por litro inválido" };
  const costo = precioRemito ?? new Decimal(a.costoPromedio.toString());
  const precio = costo.gt(0) ? costo.toDecimalPlaces(2) : null;
  const porCanje = x.porCanje === "1" || x.porCanje === "true";
  if (porCanje && !id(x.proveedorId)) return { ok: false, error: "Elegí el proveedor (la carga va a cuenta de su canje)" };
  const dia = fecha.toISOString().slice(0, 10);
  // El costo donde corresponde (antes de mover el tanque; si después falla, se anula)
  let cargaId: number | null = null, gastoId: number | null = null, aviso: string | undefined;
  if (destino === "EQUIPO") {
    if (!precio) return { ok: false, error: "El acopio todavía no tiene costo (cargá un ingreso con precio)" };
    const c = await crearCarga({ fecha: dia, equipoId: String(equipoId), choferId: x.choferId, litros: litros.toString(), precioLitro: precio.toString(), odometro: x.odometro, tanqueLleno: false, comprobante: (x.comprobante?.trim() || `Acopio ${a.nombre}`).slice(0, 40), observaciones: obs || undefined }, usuarioId);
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
        destino, equipoId, campoId, cisternaId, destinoTexto: destinoTexto || null, cargaCombustibleId: cargaId, gastoAgricolaId: gastoId, observaciones: [obs, aviso].filter(Boolean).join(" · ").slice(0, 500) || null, usuarioId,
        porCanje, proveedorId: id(x.proveedorId), comprobante: remitoDe(x),
        producto: x.producto?.trim().toUpperCase().slice(0, 60) || null, factura: normFactura(x.factura),
      } });
      await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: m }, tx);
      // FB-322: la salida a una cisterna le da ingreso a la cisterna, al mismo costo
      if (cisternaId) {
        const c = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: cisternaId } });
        const antes = new Decimal(c.litros.toString()), cc = new Decimal(c.costoPromedio.toString());
        const saldoC = antes.add(litros);
        const nuevoCosto = antes.lte(0) ? costo : antes.mul(cc).add(litros.mul(costo)).div(saldoC);
        await tx.acopioCombustible.update({ where: { id: cisternaId }, data: { litros: saldoC.toString(), costoPromedio: nuevoCosto.toDecimalPlaces(4).toString() } });
        const ing = await tx.movimientoAcopio.create({ data: { acopioId: cisternaId, fecha, tipo: "INGRESO", litros: litros.toString(), precioLitro: costo.toString(), importe: litros.mul(costo).toDecimalPlaces(2).toString(), saldoLitros: saldoC.toString(), comprobante: `Desde ${a.nombre}`.slice(0, 40), vinculadoId: m.id, observaciones: x.observaciones?.trim().slice(0, 300) || null, usuarioId } });
        await tx.movimientoAcopio.update({ where: { id: m.id }, data: { vinculadoId: ing.id } });
      }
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

/** Deshace un movimiento en su acopio (devuelve o saca los litros y recalcula el costo promedio). */
async function deshacerTx(tx: Tx, m: { id: number; acopioId: number; tipo: string; litros: { toString(): string }; importe: { toString(): string } }, usuarioId: number) {
  const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: m.acopioId } });
  const saldo = new Decimal(a.litros.toString()).sub(new Decimal(m.litros.toString()));
  if (saldo.lt(0)) throw new Error(`No se puede anular: ${a.nombre} quedaría con litros negativos (ya se usaron)`);
  // Anular una salida devuelve los litros a su mismo costo; anular un ingreso los saca y recalcula el promedio
  let costo = new Decimal(a.costoPromedio.toString());
  if (m.tipo === "INGRESO") costo = saldo.gt(0) ? new Decimal(a.litros.toString()).mul(costo).sub(new Decimal(m.importe.toString())).div(saldo) : new Decimal(0);
  else if (m.tipo === "SALIDA" && saldo.gt(0)) costo = new Decimal(a.litros.toString()).mul(costo).add(new Decimal(m.importe.toString()).abs()).div(saldo);
  await tx.acopioCombustible.update({ where: { id: a.id }, data: { litros: saldo.toString(), costoPromedio: Decimal.max(costo, 0).toDecimalPlaces(4).toString() } });
  await tx.movimientoAcopio.update({ where: { id: m.id }, data: { anulado: true } });
  await auditar({ usuarioId, operacion: "ANULAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, antes: m }, tx);
}

/**
 * Anula un movimiento: devuelve (o saca) los litros y anula la carga del equipo o el gasto del campo que generó.
 * FB-322: una salida a una cisterna y su ingreso en la cisterna se anulan juntos (anulando cualquiera de los dos).
 */
export async function anularMovimientoAcopio(movId: number, usuarioId: number): Promise<R<{ acopioId: number }>> {
  const m = await prisma.movimientoAcopio.findUnique({ where: { id: movId } });
  if (!m || m.anulado) return { ok: false, error: "El movimiento no existe o ya está anulado" };
  if (m.canjeReciboId) return { ok: false, error: "Esta carga está cubierta por un recibo del canje: anulá primero el recibo (Canje de cereal)" };
  const par = m.vinculadoId ? await prisma.movimientoAcopio.findUnique({ where: { id: m.vinculadoId } }) : null;
  try {
    await prisma.$transaction(async (tx: Tx) => {
      // Primero el ingreso en la cisterna (si esos litros ya se usaron, no se puede) y después la salida
      const orden = [m, ...(par && !par.anulado ? [par] : [])].sort((x, y) => (x.tipo === "INGRESO" ? -1 : 0) - (y.tipo === "INGRESO" ? -1 : 0));
      for (const x of orden) await deshacerTx(tx, x, usuarioId);
    });
  } catch (e) { return { ok: false, error: (e as Error).message }; }
  if (m.cargaCombustibleId) await anularCarga(m.cargaCombustibleId, usuarioId);
  if (m.gastoFlotaId) { // FB-409: el gasto del equipo del insumo
    await prisma.gastoFlota.update({ where: { id: m.gastoFlotaId }, data: { activo: false } });
    await auditar({ usuarioId, operacion: "ANULAR", modulo: "flota", registroId: m.gastoFlotaId, antes: { activo: true }, despues: { activo: false } });
  }
  if (m.gastoAgricolaId) await anularGastoAgricola(m.gastoAgricolaId, usuarioId);
  return { ok: true, acopioId: m.acopioId };
}

/** FB-339: borrar un acopio o cisterna que no tiene ningún movimiento (si tiene, no se puede: se deja inactivo). */
export async function borrarAcopio(acopioId: number, usuarioId: number): Promise<R> {
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId }, include: { _count: { select: { movimientos: true } } } });
  if (!a) return { ok: false, error: "El acopio no existe" };
  if (a._count.movimientos > 0 || Number(a.litros) !== 0) return { ok: false, error: "No se puede borrar: tiene movimientos" };
  if (await prisma.movimientoAcopio.findFirst({ where: { cisternaId: acopioId } })) return { ok: false, error: "No se puede borrar: recibió combustible de otro acopio" };
  await prisma.acopioCombustible.delete({ where: { id: acopioId } });
  await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "combustible", registroId: `acopio-${acopioId}`, antes: a });
  return { ok: true };
}

/** FB-339: pasar un acopio de tanque a cisterna o al revés (no cambia sus litros ni sus movimientos). */
export async function cambiarTipoAcopio(acopioId: number, usuarioId: number): Promise<R<{ tipo: string }>> {
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!a) return { ok: false, error: "El acopio no existe" };
  const tipo = a.tipo === "CISTERNA" ? "TANQUE" : "CISTERNA";
  await prisma.acopioCombustible.update({ where: { id: acopioId }, data: { tipo } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", registroId: `acopio-${acopioId}`, antes: { tipo: a.tipo }, despues: { tipo } });
  return { ok: true, tipo };
}

/** FB-340: datos de un movimiento como los pide el formulario (para corregirlo o para volver a cargarlo). */
export async function valoresDeMovimiento(movId: number): Promise<{ tipo: string; valores: Record<string, string> } | null> {
  const m = await prisma.movimientoAcopio.findUnique({ where: { id: movId } });
  if (!m) return null;
  const s = (x: unknown) => (x === null || x === undefined ? "" : String(x));
  const obs = m.observaciones ?? "";
  const resp = obs.match(/^Responsable: ([^·]+?)(?: · |$)/);
  const valores: Record<string, string> = { fecha: m.fecha.toISOString().slice(0, 10), litros: new Decimal(m.litros.toString()).abs().toString(), observaciones: resp ? obs.slice(resp[0].length).trim() : obs };
  if (m.tipo === "INGRESO") Object.assign(valores, { precioLitro: s(m.precioLitro), proveedorId: s(m.proveedorId), comprobante: s(m.comprobante), porCanje: m.porCanje ? "1" : "" });
  if (m.tipo === "SALIDA") {
    const carga = m.cargaCombustibleId ? await prisma.cargaCombustible.findUnique({ where: { id: m.cargaCombustibleId } }) : null;
    // FB-402: también producto, precio, remito, factura y canje (al corregir no se pierden)
    Object.assign(valores, { producto: s(m.producto), precioLitro: s(m.precioLitro), comprobante: s(m.comprobante).replace(/^R /, ""), factura: s(m.factura), porCanje: m.porCanje ? "1" : "", proveedorId: s(m.proveedorId) });
    Object.assign(valores, { destino: s(m.destino), equipoId: s(m.equipoId), campoId: s(m.campoId), cisternaId: s(m.cisternaId), destinoTexto: s(m.destinoTexto), choferId: s(carga?.choferId), odometro: s(carga?.odometro), responsable: resp ? resp[1].trim() : "" });
  }
  return { tipo: m.tipo, valores };
}

/**
 * FB-340: corregir un ingreso o una salida cargados por error: se anula el original y se registra el corregido. Si el
 * corregido no se puede guardar, el original se vuelve a cargar tal cual (queda como estaba). Los ajustes no se
 * corrigen (se anulan y se carga otro); el ingreso en una cisterna se corrige desde la salida del acopio de origen.
 */
export async function corregirMovimientoAcopio(movId: number, nuevo: EntradaSalida & { precioLitro?: string; proveedorId?: string; comprobante?: string; porCanje?: string }, usuarioId: number): Promise<R<{ aviso?: string }>> {
  const m = await prisma.movimientoAcopio.findUnique({ where: { id: movId } });
  if (!m || m.anulado) return { ok: false, error: "El movimiento no existe o ya está anulado" };
  if (m.tipo === "AJUSTE") return { ok: false, error: "Los ajustes por medición no se corrigen: anulalo y cargá otro" };
  if (m.tipo === "INGRESO" && m.vinculadoId) return { ok: false, error: "Este ingreso viene de otro acopio: corregí la salida en ese acopio" };
  const original = (await valoresDeMovimiento(movId))!;
  if (m.tipo === "INGRESO") return corregirIngreso(m, nuevo, original.valores, usuarioId);
  const an = await anularMovimientoAcopio(movId, usuarioId);
  if (!an.ok) return { ok: false, error: `No se puede corregir: ${an.error}` };
  const r = m.tipo === "INGRESO" ? await ingresoAcopio(m.acopioId, nuevo, usuarioId) : await salidaAcopio(m.acopioId, nuevo, usuarioId);
  if (r.ok) {
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", registroId: `acopio-mov-${movId}`, antes: original, despues: { corregido: nuevo } });
    return { ok: true, aviso: "aviso" in r ? (r.aviso as string | undefined) : undefined };
  }
  // No se pudo: el original vuelve a quedar cargado
  if (m.tipo === "INGRESO") await ingresoAcopio(m.acopioId, original.valores, usuarioId);
  else await salidaAcopio(m.acopioId, original.valores, usuarioId);
  return { ok: false, error: `${r.error} (el movimiento original quedó como estaba)` };
}

/**
 * FB-340: un ingreso se corrige en el lugar (aunque esos litros ya se hayan usado): cambian sus litros, precio, fecha,
 * proveedor y comprobante; el saldo del acopio se ajusta por la diferencia de litros (no puede quedar negativo) y el
 * costo promedio, por la diferencia de importe. Las salidas ya cargadas conservan el costo con que salieron.
 */
async function corregirIngreso(m: { id: number; acopioId: number; litros: { toString(): string }; importe: { toString(): string }; canjeReciboId?: number | null }, x: { fecha?: string; litros?: string; precioLitro?: string; proveedorId?: string; comprobante?: string; observaciones?: string; porCanje?: string }, antes: Record<string, string>, usuarioId: number): Promise<R<{ aviso?: string }>> {
  const fecha = fechaDe(x.fecha), litros = num(x.litros), precio = num(x.precioLitro);
  if (m.canjeReciboId) return { ok: false, error: "Esta carga está cubierta por un recibo del canje: anulá primero el recibo (Canje de cereal)" };
  const porCanje = x.porCanje === "1" || x.porCanje === "true";
  if (porCanje && !id(x.proveedorId)) return { ok: false, error: "Elegí el proveedor (la carga va a cuenta de su canje)" };
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!litros || litros.lte(0)) return { ok: false, error: "Litros inválidos" };
  if (!precio || precio.lte(0)) return { ok: false, error: "Precio por litro inválido" };
  try {
    await prisma.$transaction(async (tx: Tx) => {
      const a = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: m.acopioId } });
      const difL = litros.sub(new Decimal(m.litros.toString()));
      const importe = litros.mul(precio).toDecimalPlaces(2);
      const difImp = importe.sub(new Decimal(m.importe.toString()));
      const saldo = new Decimal(a.litros.toString()).add(difL);
      if (saldo.lt(0)) throw new Error(`No alcanza: con esa corrección el acopio quedaría en ${saldo.toString()} litros (ya se usaron)`);
      const valor = new Decimal(a.litros.toString()).mul(new Decimal(a.costoPromedio.toString())).add(difImp);
      const costo = saldo.gt(0) ? Decimal.max(valor.div(saldo), 0) : new Decimal(a.costoPromedio.toString());
      await tx.acopioCombustible.update({ where: { id: a.id }, data: { litros: saldo.toString(), costoPromedio: costo.toDecimalPlaces(4).toString() } });
      await tx.movimientoAcopio.update({ where: { id: m.id }, data: { fecha, porCanje, litros: litros.toString(), precioLitro: precio.toString(), importe: importe.toString(), proveedorId: id(x.proveedorId), comprobante: x.comprobante?.trim().slice(0, 40) || null, observaciones: x.observaciones?.trim().slice(0, 300) || null } });
      // El saldo que muestra cada movimiento, desde este en adelante, cambia por la diferencia de litros
      if (!difL.isZero()) await tx.movimientoAcopio.updateMany({ where: { acopioId: m.acopioId, id: { gte: m.id } }, data: { saldoLitros: { increment: difL.toString() } } });
      await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, antes, despues: { fecha: x.fecha, litros: litros.toString(), precioLitro: precio.toString(), proveedorId: x.proveedorId, comprobante: x.comprobante } }, tx);
    });
  } catch (e) { return { ok: false, error: (e as Error).message }; }
  return { ok: true };
}

/**
 * FB-387: borrar DEFINITIVAMENTE movimientos del acopio (para volver a importar las cargas desde cero). Cada uno se
 * anula primero (devuelve o saca los litros, como «Anular»), y después se borran el movimiento, su par en la cisterna
 * y la carga del equipo que generó. Se procesan del más nuevo al más viejo (así un ingreso cuyos litros salieron en
 * otra carga elegida se puede borrar). Los cubiertos por un recibo del canje no se borran. Todo queda en la auditoría.
 */
export async function borrarMovimientosAcopio(ids: number[], usuarioId: number): Promise<{ borrados: number; errores: string[] }> {
  const movs = await prisma.movimientoAcopio.findMany({ where: { id: { in: ids } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
  const hechos = new Set<number>();
  const errores: string[] = [];
  let borrados = 0;
  for (const m0 of movs) {
    if (hechos.has(m0.id)) continue;
    const m = await prisma.movimientoAcopio.findUnique({ where: { id: m0.id } });
    if (!m) continue;
    const etiqueta = `${m.fecha.toISOString().slice(0, 10)} · ${new Decimal(m.litros.toString()).abs().toString()} l`;
    if (m.canjeReciboId) { errores.push(`${etiqueta}: está cubierto por un recibo del canje (anulá primero el recibo)`); continue; }
    if (!m.anulado) {
      const r = await anularMovimientoAcopio(m.id, usuarioId);
      if (!r.ok) { errores.push(`${etiqueta}: ${r.error}`); continue; }
    }
    const par = m.vinculadoId ? await prisma.movimientoAcopio.findUnique({ where: { id: m.vinculadoId } }) : await prisma.movimientoAcopio.findFirst({ where: { vinculadoId: m.id } });
    const grupo = [m, ...(par ? [par] : [])];
    const cargaIds = grupo.map((x) => x.cargaCombustibleId).filter((x): x is number => x != null);
    await prisma.$transaction(async (tx: Tx) => {
      const cargas = cargaIds.length ? await tx.cargaCombustible.findMany({ where: { id: { in: cargaIds } } }) : [];
      await tx.movimientoAcopio.updateMany({ where: { id: { in: grupo.map((x) => x.id) } }, data: { vinculadoId: null } });
      await tx.movimientoAcopio.deleteMany({ where: { id: { in: grupo.map((x) => x.id) } } });
      if (cargaIds.length) await tx.cargaCombustible.deleteMany({ where: { id: { in: cargaIds } } });
      const gastoIds = grupo.map((x) => x.gastoFlotaId).filter((x): x is number => x != null); // FB-409
      if (gastoIds.length) await tx.gastoFlota.deleteMany({ where: { id: { in: gastoIds } } });
      await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, antes: { motivo: "Borrado definitivo de movimientos del acopio", movimientos: grupo, cargas }, despues: null }, tx);
    });
    for (const x of grupo) hechos.add(x.id);
    borrados++;
  }
  return { borrados, errores };
}

/**
 * FB-387: borrar DEFINITIVAMENTE cargas de combustible elegidas en la pantalla Combustible. Si la carga salió de un
 * acopio, se borra por el acopio (los litros vuelven al tanque); si no, se borra la carga sola.
 */
export async function borrarCargasDefinitivo(ids: number[], usuarioId: number): Promise<{ borrados: number; errores: string[] }> {
  const movs = await prisma.movimientoAcopio.findMany({ where: { cargaCombustibleId: { in: ids } }, select: { id: true, cargaCombustibleId: true } });
  const r = await borrarMovimientosAcopio(movs.map((m) => m.id), usuarioId);
  const delAcopio = new Set(movs.map((m) => m.cargaCombustibleId!));
  const sueltas = await prisma.cargaCombustible.findMany({ where: { id: { in: ids.filter((i) => !delAcopio.has(i)) } } });
  if (sueltas.length) {
    await prisma.$transaction(async (tx: Tx) => {
      await tx.cargaCombustible.deleteMany({ where: { id: { in: sueltas.map((c) => c.id) } } });
      await auditar({ usuarioId, operacion: "ELIMINAR", modulo: "combustible", antes: { motivo: "Borrado definitivo de cargas", cantidad: sueltas.length, cargas: sueltas }, despues: null }, tx);
    });
  }
  return { borrados: r.borrados + sueltas.length, errores: r.errores };
}

// ───────── FB-401/402/403/404: producto, remito y factura de las cargas ─────────
/** Los productos de combustible que se eligen al cargar (el código es como viene en los remitos del proveedor). */
export const PRODUCTOS_COMBUSTIBLE = [["GAS OIL", "Gasoil común"], ["EURO", "Euro"]] as const;
/** El remito de una salida: con producto (remito del proveedor) queda «R N°», como los importados del PDF. */
const remitoDe = (x: EntradaSalida) => { const t = x.comprobante?.trim().slice(0, 36); return !t ? null : x.producto && !/^R /i.test(t) ? `R ${t}` : t; };
const normFactura = (t?: string | null) => (t ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 30) || null;

/** Último precio por litro cargado de cada producto en el acopio (para proponerlo en la carga siguiente). */
export async function ultimosPreciosAcopio(acopioId: number) {
  const r: Record<string, number> = {};
  for (const [p] of PRODUCTOS_COMBUSTIBLE) {
    const m = await prisma.movimientoAcopio.findFirst({ where: { acopioId, tipo: "SALIDA", anulado: false, producto: p }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { precioLitro: true } });
    if (m) r[p] = Number(m.precioLitro);
  }
  return r;
}

/** Último precio por unidad de los otros insumos (urea, agua destilada…), según los gastos de equipo ya cargados. */
export async function ultimosPreciosInsumos() {
  const gs = await prisma.gastoFlota.findMany({ where: { activo: true, descripcion: { contains: " × " } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { descripcion: true, importe: true }, take: 500 });
  const r: Record<string, number> = {};
  for (const g of gs) {
    const m = g.descripcion.match(/^(.+?) × ([\d.,]+)$/);
    if (!m || /gas ?oil|euro/i.test(m[1])) continue;
    const nombre = m[1].trim().toUpperCase(), cant = Number(m[2].replace(/\./g, "").replace(",", "."));
    if (r[nombre] === undefined && cant > 0) r[nombre] = Math.round((Number(g.importe) / cant) * 100) / 100;
  }
  return r;
}

/** FB-402: otro insumo pedido al proveedor (urea, agua destilada…): queda como gasto del equipo (no mueve litros). */
export async function insumoAcopio(acopioId: number, x: { fecha?: string; insumo?: string; cantidad?: string; precioUnitario?: string; equipoId?: string; comprobante?: string; factura?: string; proveedorId?: string; porCanje?: string; observaciones?: string }, usuarioId: number, reusarGastoId?: number | null): Promise<R> {
  x = await conProveedor(acopioId, x); // FB-431
  const fecha = fechaDe(x.fecha), cant = num(x.cantidad), precio = num(x.precioUnitario), equipoId = id(x.equipoId);
  const insumo = (x.insumo ?? "").trim().toUpperCase().slice(0, 80);
  if (!fecha) return { ok: false, error: "Elegí la fecha" };
  if (!insumo) return { ok: false, error: "Escribí el insumo (ej. UREA)" };
  if (!cant || cant.lte(0)) return { ok: false, error: "Cantidad inválida" };
  if (!precio || precio.lte(0)) return { ok: false, error: "Precio por unidad inválido" };
  if (!equipoId) return { ok: false, error: "Elegí el equipo" };
  const porCanje = x.porCanje === "1" || x.porCanje === "true";
  if (porCanje && !id(x.proveedorId)) return { ok: false, error: "Elegí el proveedor (el insumo va a cuenta de su canje)" };
  const a = await prisma.acopioCombustible.findUnique({ where: { id: acopioId } });
  if (!a) return { ok: false, error: "Acopio inexistente" };
  const categoria = await prisma.categoriaGastoFlota.findFirst({ where: { codigo: "OTRO" } });
  const remito = x.comprobante?.trim().replace(/^R /i, "").slice(0, 36);
  const total = cant.mul(precio).toDecimalPlaces(2), desc = `${insumo} × ${cant.toString().replace(".", ",")}`.slice(0, 300);
  await prisma.$transaction(async (tx) => {
    // El gasto del equipo (o el que ya estaba cargado de antes para ese remito, FB-409)
    const g = reusarGastoId ? await tx.gastoFlota.findUniqueOrThrow({ where: { id: reusarGastoId } }) : await tx.gastoFlota.create({ data: {
      fecha, equipoId, categoria: "OTRO", categoriaId: categoria?.id ?? null, descripcion: desc,
      numeroFactura: remito ? `R ${remito}` : null, proveedorId: id(x.proveedorId), importe: total.toString(),
      observaciones: [`Del acopio ${a.nombre}`, x.observaciones?.trim() ?? ""].filter(Boolean).join(" · ").slice(0, 300),
    } as never });
    // FB-409: también como movimiento del acopio (sin litros): se ve en la cuenta, lleva remito y factura y, a cuenta
    // del canje, descuenta del crédito
    const ac = await tx.acopioCombustible.findUniqueOrThrow({ where: { id: acopioId } });
    const m = await tx.movimientoAcopio.create({ data: {
      acopioId, fecha, tipo: "INSUMO", litros: "0", precioLitro: precio.toString(), importe: total.neg().toString(), saldoLitros: ac.litros, destino: "EQUIPO", equipoId,
      producto: insumo, comprobante: remito ? `R ${remito}` : null, factura: normFactura(x.factura), porCanje, proveedorId: id(x.proveedorId), gastoFlotaId: g.id,
      observaciones: [desc, x.observaciones?.trim() ?? ""].filter(Boolean).join(" · ").slice(0, 300), usuarioId,
    } });
    await auditar({ usuarioId, operacion: "CREAR", modulo: "combustible", registroId: `acopio-mov-${m.id}`, despues: { ...m, gasto: reusarGastoId ? "existente" : g } }, tx);
  });
  return { ok: true };
}

/** FB-403: completar (o corregir) el N° de remito de una carga. */
export async function completarRemito(movId: number, remito: string, usuarioId: number): Promise<R<{ acopioId: number }>> {
  const m = await prisma.movimientoAcopio.findUnique({ where: { id: movId } });
  if (!m || m.anulado) return { ok: false, error: "El movimiento no existe o está anulado" };
  const t = remito.trim().slice(0, 36);
  const comprobante = t ? (/^R /i.test(t) ? t : `R ${t}`) : null;
  await prisma.movimientoAcopio.update({ where: { id: movId }, data: { comprobante } });
  await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", registroId: `acopio-mov-${movId}`, antes: { comprobante: m.comprobante }, despues: { comprobante } });
  return { ok: true, acopioId: m.acopioId };
}

/** FB-404: asignar el N° de factura del proveedor a varias cargas (remitos) a la vez (vacío = sacarla). */
export async function asignarFactura(ids: number[], factura: string, usuarioId: number): Promise<{ asignadas: number; errores: string[] }> {
  const f = normFactura(factura);
  const movs = await prisma.movimientoAcopio.findMany({ where: { id: { in: ids } } });
  const errores: string[] = [];
  const ok = movs.filter((m) => {
    if (m.anulado || m.tipo === "AJUSTE") { errores.push(`${m.comprobante ?? m.id}: anulado o ajuste`); return false; }
    return true;
  });
  if (ok.length) await prisma.$transaction(async (tx) => {
    await tx.movimientoAcopio.updateMany({ where: { id: { in: ok.map((m) => m.id) } }, data: { factura: f } });
    await auditar({ usuarioId, operacion: "EDITAR", modulo: "combustible", antes: { facturas: ok.map((m) => ({ id: m.id, factura: m.factura })) }, despues: { factura: f, ids: ok.map((m) => m.id) } }, tx);
  });
  return { asignadas: ok.length, errores };
}

/**
 * FB-408: saldo de litros después de cada movimiento, en orden de FECHA (y de carga dentro del mismo día), sin los
 * anulados. El saldo guardado en cada movimiento es el del momento en que se cargó: al importar (los canjes primero) o al
 * cargar con fecha anterior, no sigue el orden de las fechas.
 */
export async function saldosPorFecha(acopioId: number, en: "litros" | "importe" = "litros"): Promise<Map<number, Decimal>> {
  const ms = await prisma.movimientoAcopio.findMany({ where: { acopioId, anulado: false }, orderBy: [{ fecha: "asc" }, { id: "asc" }], select: { id: true, litros: true, importe: true } });
  let s = new Decimal(0);
  return new Map(ms.map((m) => { s = s.add(m[en].toString()); return [m.id, s]; }));
}

/** FB-416: el saldo del acopio en plata (así el euro u otros productos no lo distorsionan) y su equivalente en litros
 * de gasoil común, al último precio del gasoil común (el de la última carga; si no hay, el del último ingreso). */
export async function saldoEnPesos(acopioId: number) {
  const [suma, gasoil, ingreso, a] = await Promise.all([
    prisma.movimientoAcopio.aggregate({ where: { acopioId, anulado: false }, _sum: { importe: true } }),
    prisma.movimientoAcopio.findFirst({ where: { acopioId, anulado: false, producto: "GAS OIL", precioLitro: { gt: 0 } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { precioLitro: true } }),
    prisma.movimientoAcopio.findFirst({ where: { acopioId, anulado: false, tipo: "INGRESO", precioLitro: { gt: 0 } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { precioLitro: true } }),
    prisma.acopioCombustible.findUnique({ where: { id: acopioId }, select: { costoPromedio: true } }),
  ]);
  const pesos = new Decimal(suma._sum.importe?.toString() ?? "0");
  const p = gasoil?.precioLitro ?? ingreso?.precioLitro ?? a?.costoPromedio;
  const precio = p && Number(p) > 0 ? new Decimal(p.toString()) : null;
  return { pesos, precioGasoil: precio, litrosGasoil: precio ? pesos.div(precio).toDecimalPlaces(0) : null };
}

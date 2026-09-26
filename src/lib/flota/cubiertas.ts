// Cubiertas: cada unidad con código único; historial de instalaciones (equipo, posición, km) y eventos.
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { auditar } from "../auditoria";
import { TRANSICIONES_CUBIERTA } from "./calculos";

const hoy = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");

/** Alta de N cubiertas iguales con códigos correlativos (CUB-0001…). El costo de cada una es el unitario. */
export async function altaCubiertas(x: { cantidad: number; marca?: string; modelo?: string; medida: string; proveedorId?: number | null; fechaCompra?: Date | null; costoUnitario: string; prefijo?: string; esDemo?: boolean }, usuarioId: number) {
  if (!Number.isInteger(x.cantidad) || x.cantidad < 1 || x.cantidad > 100) throw new Error("Cantidad inválida (1 a 100)");
  if (!x.medida.trim()) throw new Error("La medida es obligatoria");
  if (new Decimal(x.costoUnitario).isNegative()) throw new Error("Costo inválido");
  const prefijo = (x.prefijo ?? "CUB").toUpperCase().replace(/[^A-Z0-9]/g, "") || "CUB";
  return prisma.$transaction(async (tx) => {
    const existentes = await tx.cubierta.findMany({ where: { codigo: { startsWith: `${prefijo}-` } }, select: { codigo: true } });
    let n = existentes.reduce((m, c) => Math.max(m, Number(c.codigo.split("-")[1]) || 0), 0);
    const codigos: string[] = [];
    for (let i = 0; i < x.cantidad; i++) {
      n++;
      const codigo = `${prefijo}-${String(n).padStart(4, "0")}`;
      const c = await tx.cubierta.create({
        data: { codigo, marca: x.marca || null, modelo: x.modelo || null, medida: x.medida.trim(), proveedorId: x.proveedorId ?? null, fechaCompra: x.fechaCompra ?? null, costoCompra: x.costoUnitario, costoAcumulado: x.costoUnitario, esDemo: x.esDemo ?? false },
      });
      await tx.eventoCubierta.create({ data: { cubiertaId: c.id, fecha: x.fechaCompra ?? hoy(), tipo: "ALTA", detalle: "Alta en stock", costo: x.costoUnitario, usuarioId } });
      codigos.push(codigo);
    }
    await auditar({ usuarioId, operacion: "ALTA", modulo: "cubiertas", despues: { codigos, medida: x.medida, costoUnitario: x.costoUnitario } }, tx);
    return codigos;
  });
}

function validarTransicion(desde: string, hacia: string) {
  if (!(TRANSICIONES_CUBIERTA[desde] ?? []).includes(hacia)) throw new Error(`No se puede pasar de ${desde} a ${hacia}`);
}

export async function instalarCubierta(id: number, p: { equipoId: number; posicion: string; km: number; fecha: Date }, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const c = await tx.cubierta.findUniqueOrThrow({ where: { id } });
    validarTransicion(c.estado, "INSTALADA");
    const posicion = p.posicion.trim().toUpperCase();
    if (!posicion) throw new Error("Indicá la posición");
    const eq = await tx.equipo.findFirst({ where: { id: p.equipoId, activo: true } });
    if (!eq) throw new Error("Equipo inválido");
    const ocupada = await tx.cubierta.findFirst({ where: { equipoId: p.equipoId, posicion, estado: "INSTALADA" } });
    if (ocupada) throw new Error(`La posición ${posicion} de ${eq.interno} ya tiene la cubierta ${ocupada.codigo}`);
    await tx.instalacionCubierta.create({ data: { cubiertaId: id, equipoId: p.equipoId, posicion, fechaInstalacion: p.fecha, kmInstalacion: p.km } });
    await tx.cubierta.update({ where: { id }, data: { estado: "INSTALADA", equipoId: p.equipoId, posicion } });
    await tx.eventoCubierta.create({ data: { cubiertaId: id, fecha: p.fecha, tipo: "INSTALACION", detalle: `${eq.interno} · posición ${posicion} · ${p.km} km`, usuarioId } });
    await auditar({ usuarioId, operacion: "INSTALAR", modulo: "cubiertas", registroId: id, despues: { equipo: eq.interno, posicion, km: p.km } }, tx);
  });
}

export async function retirarCubierta(id: number, p: { km: number; fecha: Date; motivo: string }, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const c = await tx.cubierta.findUniqueOrThrow({ where: { id } });
    validarTransicion(c.estado, "RETIRADA");
    const inst = await tx.instalacionCubierta.findFirst({ where: { cubiertaId: id, fechaRetiro: null }, orderBy: { id: "desc" } });
    if (!inst) throw new Error("No se encontró la instalación vigente");
    if (p.km < inst.kmInstalacion) throw new Error(`Los km de retiro (${p.km}) no pueden ser menores a los de instalación (${inst.kmInstalacion})`);
    const recorridos = p.km - inst.kmInstalacion;
    await tx.instalacionCubierta.update({ where: { id: inst.id }, data: { fechaRetiro: p.fecha, kmRetiro: p.km, kmRecorridos: recorridos, motivoRetiro: p.motivo || null } });
    await tx.cubierta.update({ where: { id }, data: { estado: "RETIRADA", equipoId: null, posicion: null, kmAcumulados: { increment: recorridos } } });
    await tx.eventoCubierta.create({ data: { cubiertaId: id, fecha: p.fecha, tipo: "RETIRO", detalle: `${recorridos} km recorridos${p.motivo ? ` · ${p.motivo}` : ""}`, usuarioId } });
    await auditar({ usuarioId, operacion: "RETIRAR", modulo: "cubiertas", registroId: id, despues: { km: p.km, recorridos, motivo: p.motivo } }, tx);
  });
}

/** Reparación, recapado, vuelta a stock (con costo del trabajo si corresponde) o baja. */
export async function cambiarEstadoCubierta(id: number, hacia: "REPARACION" | "RECAPADO" | "STOCK" | "BAJA", p: { fecha: Date; detalle?: string; costo?: string | null }, usuarioId: number) {
  await prisma.$transaction(async (tx) => {
    const c = await tx.cubierta.findUniqueOrThrow({ where: { id } });
    validarTransicion(c.estado, hacia);
    const costo = p.costo ? new Decimal(p.costo) : null;
    if (costo && costo.isNegative()) throw new Error("Costo inválido");
    const vuelveDeRecapado = hacia === "STOCK" && c.estado === "RECAPADO";
    await tx.cubierta.update({
      where: { id },
      data: { estado: hacia, ...(costo ? { costoAcumulado: { increment: costo.toString() } } : {}), ...(vuelveDeRecapado ? { recapados: { increment: 1 } } : {}) },
    });
    const tipo = hacia === "STOCK" ? "VUELTA_STOCK" : hacia;
    await tx.eventoCubierta.create({ data: { cubiertaId: id, fecha: p.fecha, tipo, detalle: p.detalle || null, costo: costo?.toString() ?? null, usuarioId } });
    await auditar({ usuarioId, operacion: tipo, modulo: "cubiertas", registroId: id, antes: { estado: c.estado }, despues: { estado: hacia, costo: costo?.toString() } }, tx);
  });
}

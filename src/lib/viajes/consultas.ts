import { CLIENTE_A_COMPLETAR } from "./ordenCargaTipos";
import { prisma } from "../db";
import { datosFleteros } from "../flota/fleteros";
import { ESTADOS_ACTIVOS, numeroViaje } from "./calculos";

export async function opcionesViaje() {
  const [clientes, lugares, productos, unidades, choferes, proveedores] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true, razonSocial: { not: CLIENTE_A_COMPLETAR } }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.lugar.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.unidad.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { camion: { include: { estado: true } }, acoplado: true } }),
    prisma.chofer.findMany({ where: { activo: true, estado: "ACTIVO" }, orderBy: { numero: "asc" } }),
    prisma.proveedor.findMany({ where: { activo: true, esFletero: true }, orderBy: { razonSocial: "asc" } }), // FB-204: solo fleteros
  ]);
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  return {
    clientes: clientes.map((c) => o(c.id, c.razonSocial)),
    lugares: lugares.map((l) => o(l.id, `${l.nombre}${l.provincia && l.provincia !== l.nombre ? ` (${l.provincia})` : ""}`)),
    productos: productos.map((p) => o(p.id, p.nombre)),
    // Equipo ↔ chofer: el chofer del equipo (o el habitual del tractor) y, al revés, el equipo de cada chofer.
    unidades: unidades.map((u) => ({
      ...o(u.id, `${u.nombre} - ${(u.camion.patente || u.camion.interno).toUpperCase()}${u.acoplado ? ` + ${(u.acoplado.patente || u.acoplado.interno).toUpperCase()}` : " (sin acoplado)"}`),
      chofer: String(u.choferId ?? u.camion.choferHabitualId ?? ""),
    })),
    choferes: choferes.map((c) => ({
      ...o(c.id, `${c.numero} - ${c.apellido}, ${c.nombre}`),
      unidad: String(unidades.find((u) => u.choferId === c.id)?.id ?? unidades.find((u) => !u.choferId && u.camion.choferHabitualId === c.id)?.id ?? ""),
    })),
    transportistas: proveedores.map((p) => o(p.id, p.razonSocial)),
    datosFleteros: await datosFleteros(), // FB-313: choferes y equipos de cada fletero
  };
}
export type OpcionesViaje = Awaited<ReturnType<typeof opcionesViaje>>;

export const includeViaje = {
  cliente: true,
  origen: { include: { zona: true } },
  destino: { include: { zona: true } },
  producto: true,
  unidad: true,
  campo: true,
  camion: true,
  acoplado: true,
  chofer: true,
} as const;

export async function parametroNumero(clave: string, porDefecto: number) {
  const p = await prisma.parametro.findUnique({ where: { clave } });
  const n = Number(p?.valor);
  return p && Number.isFinite(n) ? n : porDefecto;
}

/** Alertas de transporte: camiones que viajaron a un destino que requiere retorno y todavía no lo tienen. */
export async function alertasTransporte() {
  const sinRetorno = await prisma.viaje.findMany({
    where: { retornoEstado: "PENDIENTE", viajeIdaId: null, tipoTransporte: "PROPIO", estado: { in: ["EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO", "FINALIZADO"] }, destino: { zona: { requiereRetorno: true } } },
    include: { camion: true, destino: true },
    orderBy: { fecha: "asc" },
  });
  return {
    sinRetorno: sinRetorno.map((v) => ({
      id: v.id,
      texto: `Camión ${v.camion?.interno ?? "sin asignar"} viajó a ${v.destino.nombre} (${numeroViaje(v.numero)}) y todavía no tiene retorno cargado.`,
    })),
  };
}

export async function viajesEnCurso() {
  return prisma.viaje.count({ where: { estado: { in: ESTADOS_ACTIVOS } } });
}

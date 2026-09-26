import { prisma } from "../db";
import { ESTADOS_ACTIVOS, recorridoExcesivo, numeroViaje } from "./calculos";

export async function opcionesViaje() {
  const [clientes, lugares, productos, camiones, acoplados, choferes, cosechas, proveedores] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.lugar.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { zona: true } }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.equipo.findMany({ where: { activo: true, categoria: "CAMION" }, orderBy: { interno: "asc" }, include: { estado: true } }),
    prisma.equipo.findMany({ where: { activo: true, categoria: "ACOPLADO" }, orderBy: { interno: "asc" }, include: { estado: true } }),
    prisma.chofer.findMany({ where: { activo: true, estado: "ACTIVO" }, orderBy: { apellido: "asc" } }),
    prisma.cosecha.findMany({ where: { activo: true, fecha: { gte: new Date(Date.now() - 365 * 86400000) } }, include: { siembra: true }, orderBy: { fecha: "desc" } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
  ]);
  const o = (valor: number, etiqueta: string) => ({ valor: String(valor), etiqueta });
  return {
    clientes: clientes.map((c) => o(c.id, c.razonSocial)),
    lugares: lugares.map((l) => ({ ...o(l.id, `${l.nombre}${l.localidad ? ` (${l.localidad})` : ""}`), km: l.kmDesdeBase })),
    productos: productos.map((p) => o(p.id, p.nombre)),
    camiones: camiones.map((c) => ({ ...o(c.id, `${c.interno} · ${c.patente ?? ""} — ${c.estado.nombre}`), chofer: c.choferHabitualId ? String(c.choferHabitualId) : "" })),
    acoplados: acoplados.map((c) => o(c.id, `${c.interno} · ${c.patente ?? ""} — ${c.estado.nombre}`)),
    choferes: choferes.map((c) => o(c.id, `${c.apellido}, ${c.nombre}`)),
    cosechas: cosechas.map((c) => o(c.id, `${c.fecha.toISOString().slice(0, 10)} · ${c.siembra.nombre} · ${c.toneladas.toString()} t`)),
    transportistas: proveedores.map((p) => o(p.id, p.razonSocial)),
  };
}
export type OpcionesViaje = Awaited<ReturnType<typeof opcionesViaje>>;

export const includeViaje = {
  cliente: true,
  origen: { include: { zona: true } },
  destino: { include: { zona: true } },
  producto: true,
  camion: true,
  acoplado: true,
  chofer: true,
} as const;

export async function parametroNumero(clave: string, porDefecto: number) {
  const p = await prisma.parametro.findUnique({ where: { clave } });
  const n = Number(p?.valor);
  return p && Number.isFinite(n) ? n : porDefecto;
}

/** Alertas de transporte: camiones fuera de zona sin retorno y recorridos excepcionales. */
export async function alertasTransporte() {
  const tolerancia = await parametroNumero("KM_TOLERANCIA_PORC", 20);
  const sinRetorno = await prisma.viaje.findMany({
    where: { retornoEstado: "PENDIENTE", viajeIdaId: null, estado: { in: ["EN_VIAJE", "EN_DESTINO", "DESCARGANDO", "RETORNANDO", "FINALIZADO"] }, destino: { zona: { requiereRetorno: true } } },
    include: { camion: true, destino: true },
    orderBy: { fecha: "asc" },
  });
  const recientes = await prisma.viaje.findMany({
    where: { estado: { not: "CANCELADO" }, fecha: { gte: new Date(Date.now() - 60 * 86400000) } },
    include: { destino: { include: { zona: true } }, camion: true },
  });
  const excesivos = recientes
    .map((v) => ({ v, motivo: recorridoExcesivo(v, v.destino.zona.kmMaximo, tolerancia) }))
    .filter((x) => x.motivo);
  return {
    sinRetorno: sinRetorno.map((v) => ({
      id: v.id,
      texto: `Camión ${v.camion?.interno ?? "sin asignar"} viajó a ${v.destino.localidad ?? v.destino.nombre} (${numeroViaje(v.numero)}) y todavía no tiene retorno asignado.`,
    })),
    excesivos: excesivos.map(({ v, motivo }) => ({ id: v.id, texto: `${numeroViaje(v.numero)} (${v.camion?.interno ?? "—"}): ${motivo}` })),
  };
}

export async function viajesEnCurso() {
  return prisma.viaje.count({ where: { estado: { in: ESTADOS_ACTIVOS } } });
}

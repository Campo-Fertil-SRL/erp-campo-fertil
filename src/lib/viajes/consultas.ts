import { prisma } from "../db";
import { ESTADOS_ACTIVOS, numeroViaje } from "./calculos";

export async function opcionesViaje() {
  const [clientes, lugares, productos, unidades, choferes, cosechas, proveedores, campos, lotes] = await Promise.all([
    prisma.cliente.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    prisma.lugar.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.productoCarga.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.unidad.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, include: { camion: { include: { estado: true } }, acoplado: true } }),
    prisma.chofer.findMany({ where: { activo: true, estado: "ACTIVO" }, orderBy: { apellido: "asc" } }),
    // Cosechas del último año; la activa (siembra no cerrada) es la que se propone para el lote (FB-052)
    prisma.cosecha.findMany({ where: { activo: true, siembra: { activo: true }, fecha: { gte: new Date(Date.now() - 365 * 86400000) } }, include: { siembra: { include: { lote: true, cultivo: true, campania: true } } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }),
    prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } }),
    prisma.lote.findMany({ where: { activo: true, campo: { activo: true } }, include: { campo: true }, orderBy: [{ campo: { nombre: "asc" } }, { nombre: "asc" }] }),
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
      ...o(c.id, `${c.apellido}, ${c.nombre}`),
      unidad: String(unidades.find((u) => u.choferId === c.id)?.id ?? unidades.find((u) => !u.choferId && u.camion.choferHabitualId === c.id)?.id ?? ""),
    })),
    cosechas: cosechas.map((c) => ({ ...o(c.id, `${c.siembra.cultivo.nombre} ${c.siembra.campania.ciclo ?? c.siembra.campania.nombre} · cosecha del ${c.fecha.toISOString().slice(0, 10).split("-").reverse().join("/")} · ${Number(c.toneladas).toLocaleString("es-AR")} t${c.siembra.estado === "CERRADA" ? " (campaña cerrada)" : ""}`), campo: String(c.siembra.lote.campoId), lote: String(c.siembra.loteId), activa: c.siembra.estado !== "CERRADA" })),
    // Campo · lote de donde sale la mercadería propia (FB-052)
    lotes: lotes.map((l) => ({ ...o(l.id, `${l.campo.nombre} · ${l.nombre}`), campo: String(l.campoId) })),
    campos: campos.map((c) => o(c.id, c.nombre)),
    transportistas: proveedores.map((p) => o(p.id, p.razonSocial)),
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

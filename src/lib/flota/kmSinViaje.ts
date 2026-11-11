// FB-174: km del GPS que no tienen un viaje cargado, para revisar si falta ingresar alguno.
//  · Por mes (con lo ya importado): km del GPS del mes − km de los viajes del camión en ese mes (km reales; si no,
//    los CTG/RTO o los estimados; más el regreso vacío, que sin dato son los km de la ida).
//  · Por día (cuando el informe del GPS se importó con el detalle diario): km del día y los viajes de ese día. Un día
//    con km y sin viaje ese día ni el anterior se marca para revisar (un viaje largo puede seguir al día siguiente).
import { Decimal } from "decimal.js";
import { prisma } from "../db";
import { kmDe, numeroViaje } from "../viajes/calculos";
import { kmInformados, mesIso } from "./kmMensual";

export const KM_MINIMO_DIA = 30; // por debajo, movimientos menores (taller, playa): no se marcan

const kmDeViaje = (v: { kmReales: number | null; kmCargados: number | null; kmEstimados: number | null; kmVacios: number | null; retornoEstado: string; kmVaciosRegreso: number | null }) => {
  const ida = kmDe(v).total;
  const regreso = v.retornoEstado === "VACIO" ? v.kmVaciosRegreso ?? ida : v.kmVaciosRegreso ?? 0;
  return ida + regreso;
};

export async function kmSinViaje(desde: string, hasta: string, camionId?: number | null) {
  const ini = new Date(`${desde}-01T00:00:00Z`);
  const [hy, hm] = hasta.split("-").map(Number);
  const fin = new Date(Date.UTC(hy, hm, 0));
  const [camiones, informados, viajes, diarios] = await Promise.all([
    prisma.equipo.findMany({ where: { categoria: "CAMION", ...(camionId ? { id: camionId } : {}) }, orderBy: [{ activo: "desc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, activo: true } }),
    kmInformados(desde, hasta),
    prisma.viaje.findMany({
      // Un día antes del período: un viaje del último día del mes anterior puede explicar los km del primer día
      where: { camionId: camionId ? camionId : { not: null }, estado: { notIn: ["CANCELADO", "PENDIENTE"] }, tipoTransporte: { not: "CONTRATADO" }, fecha: { gte: new Date(ini.getTime() - 86400000), lte: fin } },
      select: { id: true, numero: true, fecha: true, camionId: true, kmReales: true, kmCargados: true, kmEstimados: true, kmVacios: true, retornoEstado: true, kmVaciosRegreso: true, origen: { select: { nombre: true } }, destino: { select: { nombre: true } } },
      orderBy: [{ fecha: "asc" }, { numero: "asc" }],
    }),
    prisma.kmDiarioEquipo.findMany({ where: { fecha: { gte: ini, lte: fin }, ...(camionId ? { equipoId: camionId } : {}) }, orderBy: { fecha: "asc" } }),
  ]);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const meses: { camionId: number; mes: string; kmGps: number | null; kmViajes: number; viajes: number; diferencia: number | null; conDetalle: boolean }[] = [];
  const dias: { camionId: number; fecha: string; kmGps: number; viajes: { id: number; numero: string; km: number; recorrido: string }[]; kmViajes: number; viajeDiaAnterior: boolean; revisar: "sin_viaje" | "dia_anterior" | null }[] = [];
  const mesesLista: string[] = [];
  for (let d = new Date(ini); d <= fin; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) mesesLista.push(mesIso(d));
  for (const c of camiones) {
    const suyos = viajes.filter((v) => v.camionId === c.id);
    for (const mes of mesesLista) {
      const vm = suyos.filter((v) => mesIso(v.fecha) === mes);
      const kmGps = informados.get(`${c.id}|${mes}`) ?? null;
      const kmViajes = vm.reduce((a, v) => a + kmDeViaje(v), 0);
      const conDetalle = diarios.some((d) => d.equipoId === c.id && mesIso(d.fecha) === mes);
      if (kmGps === null && !vm.length) continue;
      meses.push({ camionId: c.id, mes, kmGps, kmViajes, viajes: vm.length, diferencia: kmGps === null ? null : kmGps - kmViajes, conDetalle });
    }
    for (const d of diarios.filter((x) => x.equipoId === c.id)) {
      const f = iso(d.fecha), ant = iso(new Date(d.fecha.getTime() - 86400000));
      const del = suyos.filter((v) => iso(v.fecha) === f);
      const km = new Decimal(d.km.toString()).toNumber();
      const viajeDiaAnterior = suyos.some((v) => iso(v.fecha) === ant);
      dias.push({
        camionId: c.id, fecha: f, kmGps: km, viajeDiaAnterior,
        viajes: del.map((v) => ({ id: v.id, numero: numeroViaje(v.numero), km: kmDeViaje(v), recorrido: `${v.origen.nombre} → ${v.destino.nombre}` })),
        kmViajes: del.reduce((a, v) => a + kmDeViaje(v), 0),
        revisar: km >= KM_MINIMO_DIA && !del.length ? (viajeDiaAnterior ? "dia_anterior" : "sin_viaje") : null,
      });
    }
  }
  return { camiones, meses, dias, mesesLista };
}

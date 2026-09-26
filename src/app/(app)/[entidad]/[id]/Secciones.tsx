import Link from "next/link";
import { prisma } from "@/lib/db";
import { tn, num } from "@/lib/formato";
import { CATEGORIA_A_SLUG } from "@/lib/flota/estados";
import { Insignia } from "@/components/ui";

export async function SeccionChofer({ choferId }: { choferId: number }) {
  const unidades = await prisma.unidad.findMany({ where: { choferId, activo: true }, include: { camion: { include: { estado: true } }, acoplado: true } });
  const chofer = await prisma.chofer.findUniqueOrThrow({ where: { id: choferId } });
  const sinSueldo = chofer.modalidadLiquidacion?.startsWith("SUELDO_FIJO") && !(Number(chofer.sueldoFijo) > 0);
  return (
    <section className="tarjeta mt-5 p-4 md:p-5">
      {sinSueldo && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">⚠ Ficha incompleta: la modalidad es con sueldo fijo pero falta el importe del sueldo (hasta cargarlo, la liquidación no lo suma).</p>}
      <h2 className="mb-2 text-sm font-semibold">Equipo habitual</h2>
      {unidades.length === 0 ? (
        <p className="text-sm text-gray-500">No tiene equipo habitual. Se asigna desde Flota → Equipos (campo “Chofer habitual”).</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {unidades.map((e) => (
            <li key={e.id}><Link className="text-marca-700 hover:underline" href={`/unidades/${e.id}`}>{e.nombre}</Link>: {e.camion.patente ?? e.camion.interno}{e.acoplado ? ` + ${e.acoplado.patente ?? e.acoplado.interno}` : ""} <Insignia color={e.camion.estado.color}>{e.camion.estado.nombre}</Insignia></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export async function SeccionCosecha({ cosechaId }: { cosechaId: number }) {
  const c = await prisma.cosecha.findUniqueOrThrow({ where: { id: cosechaId }, include: { siembra: true, viajes: { where: { estado: { not: "CANCELADO" } }, include: { camion: true, destino: true }, orderBy: { fecha: "asc" } } } });
  const tnViajes = c.viajes.reduce((a, v) => a + Number(v.toneladas ?? 0), 0);
  return (
    <section className="tarjeta mt-5 p-4 text-sm">
      <p className="mb-2">Siembra: <Link className="text-marca-700 hover:underline" href={`/siembras/${c.siembraId}`}>{c.siembra.nombre}</Link></p>
      <h2 className="mb-2 font-semibold">Viajes que transportan esta cosecha ({c.viajes.length}) · {num(tnViajes)} t de {num(c.toneladas)} t</h2>
      {c.viajes.length === 0 ? <p className="text-gray-500">Para vincular un viaje, elegí esta cosecha en el campo “Cosecha” del viaje.</p> : (
        <ul className="space-y-1">{c.viajes.map((v) => <li key={v.id}><Link className="text-marca-700 hover:underline" href={`/viajes/${v.id}`}>V-{String(v.numero).padStart(5, "0")}</Link> · {tn(v.toneladas)} t → {v.destino.nombre} · {v.tipoTransporte === "CONTRATADO" ? "contratado" : v.camion?.patente ?? v.camion?.interno ?? "propio"}</li>)}</ul>
      )}
    </section>
  );
}

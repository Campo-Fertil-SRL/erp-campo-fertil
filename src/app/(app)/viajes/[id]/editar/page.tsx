import { notFound, redirect } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesViaje } from "@/lib/viajes/consultas";
import { ESTADOS_CERRADOS, numeroViaje, type EstadoViaje } from "@/lib/viajes/calculos";
import { fechaInput, pesos } from "@/lib/formato";
import { Encabezado } from "@/components/ui";
import { FormViaje } from "../../FormViaje";
import { guardarViajeAccion } from "../../acciones";

const MOD: Record<string, string> = { POR_TONELADA: "por tonelada", POR_KM: "por km", POR_VIAJE: "por viaje" };

export default async function EditarViaje({ params }: { params: Promise<{ id: string }> }) {
  await requerirPermisoPagina("viajes.editar");
  const id = Number((await params).id);
  const v = Number.isInteger(id) ? await prisma.viaje.findUnique({ where: { id }, include: { tarifa: true } }) : null;
  if (!v) notFound();
  if (ESTADOS_CERRADOS.includes(v.estado as EstadoViaje)) redirect(`/viajes/${id}`);
  const opciones = await opcionesViaje();
  // Mantener seleccionables el camión/acoplado/chofer actuales aunque hoy estén ocupados o inactivos.
  const s = (n: number | null | undefined) => (n == null ? "" : String(n));
  const valores = {
    fecha: fechaInput(v.fecha), clienteId: s(v.clienteId), origenId: s(v.origenId), destinoId: s(v.destinoId), productoId: s(v.productoId),
    toneladas: v.toneladas?.toString() ?? "", camionId: s(v.camionId), acopladoId: s(v.acopladoId), choferId: s(v.choferId),
    kmEstimados: s(v.kmEstimados), kmReales: s(v.kmReales), kmCargados: s(v.kmCargados), kmVacios: s(v.kmVacios),
    importeManual: v.importeManual ? v.importe.toString() : "", observaciones: v.observaciones ?? "", viajeIdaId: s(v.viajeIdaId),
    cosechaId: s(v.cosechaId), tipoTransporte: v.tipoTransporte, transportistaId: s(v.transportistaId),
  };
  const snap = v.tarifaModalidad ? `${v.tarifa?.nombre ?? "tarifa"} — ${pesos(v.tarifaValor)} ${MOD[v.tarifaModalidad]}` : null;
  return (
    <>
      <Encabezado titulo={`Editar ${numeroViaje(v.numero)}`} volver={`/viajes/${id}`} />
      <FormViaje accion={guardarViajeAccion.bind(null, id)} opciones={opciones} valores={valores} tarifaSnapshot={snap} cancelarHref={`/viajes/${id}`} />
    </>
  );
}

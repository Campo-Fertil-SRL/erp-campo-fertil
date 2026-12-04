import { notFound, redirect } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesViaje } from "@/lib/viajes/consultas";
import { numeroViaje } from "@/lib/viajes/calculos";
import { motivoNoEditable } from "@/lib/viajes/servicio";
import { fechaInput } from "@/lib/formato";
import { Aviso, Encabezado } from "@/components/ui";
import { FormViaje } from "../../FormViaje";
import { guardarViajeAccion } from "../../acciones";


export default async function EditarViaje({ params }: { params: Promise<{ id: string }> }) {
  await requerirPermisoPagina("viajes.editar");
  const id = Number((await params).id);
  const v = Number.isInteger(id) ? await prisma.viaje.findUnique({ where: { id },  }) : null;
  if (!v) notFound();
  if (await motivoNoEditable(prisma, v)) redirect(`/viajes/${id}`); // FB-323: también finalizados, hasta la liquidación
  const opciones = await opcionesViaje();
  // Mantener seleccionables el camión/acoplado/chofer actuales aunque hoy estén ocupados o inactivos.
  const s = (n: number | null | undefined) => (n == null ? "" : String(n));
  const valores = {
    fecha: fechaInput(v.fecha), clienteId: v.aCompletar ? "" : s(v.clienteId), // FB-309: el cliente provisorio no se muestra: hay que elegir el real
    origenId: s(v.origenId), destinoId: s(v.destinoId), productoId: s(v.productoId),
    toneladas: v.toneladas?.toString() ?? "", toneladasDestino: v.toneladasDestino?.toString() ?? "",
    tipoTransporte: v.tipoTransporte, unidadId: s(v.unidadId), choferId: s(v.choferId), transportistaId: s(v.transportistaId),
    tarifaClienteModalidad: v.tarifaModalidad ?? "", tarifaClienteValor: v.tarifaValor?.toString() ?? "",
    tarifaFleteroModalidad: v.fleteroModalidad ?? "", tarifaFleteroValor: v.fleteroValor?.toString() ?? "",
    // Tarifa del chofer como monto (FB-033); en viajes anteriores con $/t o $/viaje se toma ese valor
    tarifaChoferModalidad: v.tarifaChoferModalidad ?? ({ TONELADA: "POR_TONELADA", VIAJE: "POR_VIAJE" } as Record<string, string>)[v.comisionBase ?? ""] ?? "",
    tarifaChoferValor: v.tarifaChoferValor?.toString() ?? (v.comisionBase === "TONELADA" || v.comisionBase === "VIAJE" ? v.comisionValor?.toString() ?? "" : ""),
    cartaPorte: v.cartaPorte ?? "",
    fleteroDominio: v.fleteroDominio ?? "", fleteroAcoplado: v.fleteroAcoplado ?? "", fleteroChofer: v.fleteroChofer ?? "", fleteroChoferCuil: v.fleteroChoferCuil ?? "", // FB-303/313
    kmCargados: v.kmCargados != null ? String(v.kmCargados) : "", kmReales: v.kmReales != null ? String(v.kmReales) : "",
    tarifaLlena: v.tarifaLlena === true ? "SI" : v.tarifaLlena === false ? "NO" : "", porcentajeTarifa: v.porcentajeTarifa ? v.porcentajeTarifa.toString().replace(".", ",") : "",
    aforo: v.aforo ? "1" : "", toneladasAforo: v.toneladasAforo?.toString() ?? "", movimientoInterno: v.movimientoInterno ? "1" : "", vaAPlanta: v.vaAPlanta ? "1" : "",
    tieneRetorno: v.viajeIdaId ? "" : ["PENDIENTE", "CONFIRMADO", "ANULADO"].includes(v.retornoEstado) ? "SI" : "NO", retornoOrigenId: s(v.retornoOrigenId), retornoDestinoId: s(v.retornoDestinoId), observaciones: v.observaciones ?? "", viajeIdaId: s(v.viajeIdaId),
  };
  const legado = v.tarifaModalidad === "POR_KM" || v.comisionBase === "KM";
  return (
    <>
      <Encabezado titulo={`Editar ${numeroViaje(v.numero)}`} volver={`/viajes/${id}`} />
      {legado && <Aviso tipo="info">Este viaje se cargó con una tarifa por kilómetro (sistema anterior). Al guardar hay que indicar las tarifas por tonelada o por viaje.</Aviso>}
      <FormViaje accion={guardarViajeAccion.bind(null, id)} opciones={opciones} valores={valores} cancelarHref={`/viajes/${id}`} />
    </>
  );
}

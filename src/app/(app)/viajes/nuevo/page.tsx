import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { opcionesViaje } from "@/lib/viajes/consultas";
import { numeroViaje } from "@/lib/viajes/calculos";
import { Aviso, Encabezado } from "@/components/ui";
import { FormViaje } from "../FormViaje";
import { guardarViajeAccion } from "../acciones";

export const metadata = { title: "Nuevo viaje" };

export default async function NuevoViaje({ searchParams }: { searchParams: Promise<{ retornoDe?: string }> }) {
  await requerirPermisoPagina("viajes.crear");
  const opciones = await opcionesViaje();
  const valores: Record<string, string> = { fecha: new Date().toISOString().slice(0, 10) };
  const idaId = Number((await searchParams).retornoDe);
  const ida = idaId ? await prisma.viaje.findUnique({ where: { id: idaId } }) : null;
  if (ida) {
    Object.assign(valores, {
      viajeIdaId: String(ida.id),
      // Sale del origen de retorno previsto en la ida (por defecto su destino) hacia el destino previsto (FB-036)
      origenId: String(ida.retornoOrigenId ?? ida.destinoId),
      ...(ida.retornoDestinoId ? { destinoId: String(ida.retornoDestinoId) } : {}),
      tipoTransporte: ida.tipoTransporte,
      unidadId: ida.unidadId ? String(ida.unidadId) : "",
      choferId: ida.choferId ? String(ida.choferId) : "",
      transportistaId: ida.transportistaId ? String(ida.transportistaId) : "",
    });
  }
  return (
    <>
      <Encabezado titulo={ida ? `Retorno de ${numeroViaje(ida.numero)}` : "Nuevo viaje"} volver={ida ? `/viajes/${ida.id}` : "/viajes"} />
      {ida && <Aviso tipo="info">Viaje de retorno: es un viaje más (con su cliente, carga y tarifas) que queda vinculado al de origen. Sale desde el destino de la ida con el mismo equipo; el equipo debe estar libre (finalizá la ida primero si sigue en curso).</Aviso>}
      <FormViaje accion={guardarViajeAccion.bind(null, null)} opciones={opciones} valores={valores} cancelarHref="/viajes" />
    </>
  );
}

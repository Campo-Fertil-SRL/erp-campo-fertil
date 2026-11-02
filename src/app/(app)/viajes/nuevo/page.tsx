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
  // Los viajes nuevos arrancan con tarifa llena (FB-130)
  const valores: Record<string, string> = { fecha: new Date().toISOString().slice(0, 10), tarifaLlena: "SI" };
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
      {ida && <Aviso tipo="info">Viaje de retorno: es un viaje más (con su cliente, carga y tarifas) que queda vinculado al de origen. Sale con el mismo equipo y chofer aunque la ida todavía esté en viaje. El retorno queda <b>Pendiente</b> hasta que se cargan sus toneladas de origen; pasa a En viaje con esas toneladas y se finaliza recién con las de descarga (lo mismo la ida).</Aviso>}
      <FormViaje accion={guardarViajeAccion.bind(null, null)} opciones={opciones} valores={valores} cancelarHref="/viajes" />
    </>
  );
}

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
      origenId: String(ida.destinoId),
      camionId: ida.camionId ? String(ida.camionId) : "",
      acopladoId: ida.acopladoId ? String(ida.acopladoId) : "",
      choferId: ida.choferId ? String(ida.choferId) : "",
    });
  }
  return (
    <>
      <Encabezado titulo={ida ? `Retorno de ${numeroViaje(ida.numero)}` : "Nuevo viaje"} volver={ida ? `/viajes/${ida.id}` : "/viajes"} />
      {ida && <Aviso tipo="info">Viaje de vuelta: sale desde el destino de la ida con el mismo equipo. Al guardarlo, la ida queda con “retorno confirmado”. El camión debe estar libre (finalizá la ida primero si sigue en curso).</Aviso>}
      <FormViaje accion={guardarViajeAccion.bind(null, null)} opciones={opciones} valores={valores} cancelarHref="/viajes" />
    </>
  );
}

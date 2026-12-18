import { notFound } from "next/navigation";
import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Aviso, Encabezado } from "@/components/ui";
import { SeccionCampo } from "../../../[entidad]/[id]/SeccionCampo";

export const metadata = { title: "Lotes y cultivos" };

/** FB-182: lotes y cultivos del campo en su propia pantalla (antes, al pie de la ficha del campo). */
export default async function LotesYCultivos({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ciclo?: string; ok?: string }> }) {
  const u = await requerirPermisoPagina("campos.ver");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const campo = await prisma.campo.findUnique({ where: { id }, select: { nombre: true } });
  if (!campo) notFound();
  const sp = await searchParams;
  return (
    <>
      <Encabezado titulo={`Lotes y cultivos · ${campo.nombre}`} subtitulo="Lotes del campo, sus cultivos por ciclo (con las fechas de inicio y fin), ganado y cosechas" volver={`/campos/${id}`} />
      {sp.ok && <Aviso>{sp.ok}</Aviso>}
      <SeccionCampo campoId={id} ciclo={sp.ciclo} permisos={u.permisos} />
    </>
  );
}

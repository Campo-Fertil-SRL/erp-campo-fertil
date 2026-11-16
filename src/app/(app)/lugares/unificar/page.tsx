import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { movimientosDeLugares } from "@/lib/lugares/unificar";
import { FormUnificarLugares } from "./FormUnificarLugares";

export const metadata = { title: "Unificar orígenes y destinos" };

/** Unificar orígenes y destinos repetidos (FB-207): ej. «Pto. Quequén» y «Puerto Quequén» pasan a ser uno solo. */
export default async function UnificarLugares() {
  await requerirPermisoPagina("lugares.editar");
  const lugares = await prisma.lugar.findMany({ where: { activo: true, unificadoEnId: null }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true, localidad: true, provincia: true } });
  const mov = await movimientosDeLugares(lugares.map((c) => c.id));
  return (
    <>
      <Encabezado titulo="Unificar orígenes y destinos" subtitulo="Para lugares cargados con nombres distintos que son el mismo (ej. «Pto. Quequén» y «Puerto Quequén»)" volver="/lugares" />
      <FormUnificarLugares lugares={lugares.map((c) => ({ id: c.id, nombre: c.nombre, donde: [c.localidad, c.provincia].filter(Boolean).join(", "), ...mov.get(c.id)! }))} />
    </>
  );
}

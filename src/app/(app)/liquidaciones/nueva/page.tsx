import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormNueva } from "../FormNueva";

export const metadata = { title: "Nueva liquidación" };

export default async function NuevaLiquidacion() {
  await requerirPermisoPagina("liquidaciones.crear");
  const choferes = await prisma.chofer.findMany({ where: { activo: true }, orderBy: { apellido: "asc" } });
  const hoy = new Date();
  const desde = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const hasta = hoy.toISOString().slice(0, 10);
  return (
    <>
      <Encabezado titulo="Nueva liquidación" subtitulo="Se incluyen los viajes FINALIZADOS del período que todavía no fueron liquidados, sus viáticos y los adelantos pendientes" volver="/liquidaciones" />
      <FormNueva choferes={choferes.map((c) => ({ valor: String(c.id), etiqueta: `${c.apellido}, ${c.nombre}` }))} desde={desde} hasta={hasta} />
    </>
  );
}

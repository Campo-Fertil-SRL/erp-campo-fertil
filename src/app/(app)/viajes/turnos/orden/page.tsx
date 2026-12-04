import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { opcionesViaje } from "@/lib/viajes/consultas";
import { diaValido } from "@/lib/viajes/turnos";
import { FormOrden } from "./FormOrden";
import { cerealesPorCampo } from "@/lib/viajes/ordenCarga";

export const metadata = { title: "Orden de carga" };

/** FB-309: nueva orden de carga (crea el viaje). */
export default async function NuevaOrden({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  await requerirPermisoPagina("viajes.crear");
  const sp = await searchParams;
  const [o, campos, cereales] = await Promise.all([opcionesViaje(), prisma.campo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { id: true, nombre: true } }), cerealesPorCampo()]);
  const dia = diaValido(sp.dia) ?? new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  return (
    <>
      <Encabezado titulo="Nueva orden de carga" subtitulo="Al guardarla se crea el viaje con su número; queda «a completar» hasta cargar el cliente, los kilos de origen y las tarifas" volver={`/viajes/turnos?dia=${dia}`} />
      <FormOrden op={{ campos: campos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre, cereales: cereales[String(c.id)] ?? [] })), productos: o.productos, lugares: o.lugares, unidades: o.unidades, choferes: o.choferes, transportistas: o.transportistas, datosFleteros: o.datosFleteros }} inicial={{ fecha: dia, tipoTransporte: "PROPIO" }} />
    </>
  );
}

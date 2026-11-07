import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { opcionesIngreso } from "@/lib/planta/consultas";
import { FormIngreso } from "../FormIngreso";
import { guardarIngresoAccion } from "../acciones";

export const metadata = { title: "Nuevo ingreso a planta" };

export default async function NuevoIngreso({ searchParams }: { searchParams: Promise<{ viaje?: string }> }) {
  await requerirPermisoPagina("planta.crear");
  const sp = await searchParams;
  const o = await opcionesIngreso(/^\d+$/.test(sp.viaje ?? "") ? Number(sp.viaje) : null);
  const valores: Record<string, string> = { fecha: new Date().toISOString().slice(0, 10), estadoServicios: "PENDIENTE" };
  // Desde un viaje («Registrar ingreso en planta»): se completa con sus datos
  const v = sp.viaje ? o.viajes.find((x) => x.valor === sp.viaje) : null;
  if (v) Object.assign(valores, { viajeId: v.valor, fecha: v.fecha, productoId: v.productoId, cartaPorte: v.cartaPorte, kgSinMerma: v.kg, localidad: v.localidad });
  return (
    <>
      <Encabezado titulo="Nuevo ingreso a planta" volver="/planta" />
      <FormIngreso opciones={o} valores={valores} accion={guardarIngresoAccion.bind(null, null)} cancelar="/planta" />
    </>
  );
}

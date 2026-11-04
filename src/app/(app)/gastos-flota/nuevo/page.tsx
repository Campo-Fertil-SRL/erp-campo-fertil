import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormGastoFlota } from "./FormGastoFlota";

export const metadata = { title: "Nuevo gasto de flota" };

/** Alta de gasto de flota con opción de repartirlo entre vehículos y en meses (FB-143); la edición sigue siendo la genérica. */
export default async function NuevoGastoFlota() {
  await requerirPermisoPagina("gastos_flota.crear");
  const [equipos, proveedores] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, categoria: true } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  ]);
  return (
    <>
      <Encabezado titulo="Nuevo gasto" volver="/gastos-flota" />
      <FormGastoFlota
        equipos={equipos.map((e) => ({ id: e.id, nombre: `${e.interno}${e.patente ? ` · ${e.patente}` : ""}`, categoria: e.categoria }))}
        proveedores={proveedores.map((p) => ({ id: p.id, nombre: p.razonSocial }))}
        hoy={new Date().toISOString().slice(0, 10)}
      />
    </>
  );
}

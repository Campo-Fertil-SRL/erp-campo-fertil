import { requerirPermisoPagina } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Encabezado } from "@/components/ui";
import { FormGastoFlota } from "./FormGastoFlota";
import { categoriasGastoFlota } from "@/lib/flota/categoriasGasto";
import { Estimados } from "../Estimados";

export const metadata = { title: "Nuevo gasto de flota" };

/** Alta de gasto de flota con opción de repartirlo entre vehículos y en meses (FB-143); la edición sigue siendo la genérica. */
export default async function NuevoGastoFlota() {
  await requerirPermisoPagina("gastos_flota.crear");
  const [equipos, unidades, proveedores, categorias] = await Promise.all([
    prisma.equipo.findMany({ where: { activo: true }, orderBy: [{ categoria: "asc" }, { interno: "asc" }], select: { id: true, interno: true, patente: true, categoria: true } }),
    prisma.unidad.findMany({ where: { activo: true, camion: { activo: true } }, orderBy: { nombre: "asc" }, select: { nombre: true, camionId: true, acopladoId: true } }),
    prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
    categoriasGastoFlota(),
  ]);
  // FB-148: las unidades (tractor + acoplado) son una sola opción y su gasto va al tractor (los costos del acoplado
  // ya suman al tractor en el resultado); aparte, los tractores y acoplados que no están en ninguna unidad
  const dom = (e?: { patente: string | null; interno: string }) => (e ? e.patente ?? e.interno : "");
  const porId = new Map(equipos.map((e) => [e.id, e]));
  const enUnidad = new Set(unidades.flatMap((u) => [u.camionId, u.acopladoId ?? 0]));
  const opciones = [
    ...unidades.filter((u) => porId.has(u.camionId)).filter((u, i, a) => a.findIndex((x) => x.camionId === u.camionId) === i)
      .map((u) => ({ id: u.camionId, nombre: `${[dom(porId.get(u.camionId)), u.acopladoId ? dom(porId.get(u.acopladoId)) : ""].filter(Boolean).join(" + ")} · ${u.nombre}`, categoria: "UNIDAD" })),
    ...equipos.filter((e) => e.categoria !== "OTRO" && !enUnidad.has(e.id)).map((e) => ({ id: e.id, nombre: `${e.interno}${e.patente ? ` · ${e.patente}` : ""}`, categoria: e.categoria })),
    ...equipos.filter((e) => e.categoria === "OTRO").map((e) => ({ id: e.id, nombre: `${e.interno}${e.patente ? ` · ${e.patente}` : ""}`, categoria: e.categoria })),
  ];
  return (
    <>
      <Encabezado titulo="Nuevo gasto" subtitulo="Gasto a mano; más abajo, las amortizaciones y el service estimado por km" volver="/gastos-flota" />
      <FormGastoFlota
        equipos={opciones}
        proveedores={proveedores.map((p) => ({ id: p.id, nombre: p.razonSocial }))}
        categorias={categorias.map((c) => ({ codigo: c.codigo, nombre: c.nombre }))}
        hoy={new Date().toISOString().slice(0, 10)}
      />
      {/* FB-244: antes estaban en «Resultado de camiones» */}
      <Estimados puedeEditar />
    </>
  );
}

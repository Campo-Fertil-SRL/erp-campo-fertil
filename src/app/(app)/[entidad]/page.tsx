import { notFound, redirect } from "next/navigation";
import { traerCosechasAccion } from "../planta/acciones";
import { requerirPermisoPagina } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { SOLAPA_DE_MAESTRO } from "@/lib/nav";
import { ListadoEntidad, type FiltrosPagina } from "@/components/ListadoEntidad";
import { tienePermiso } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CrearPorProducto } from "../campanias/CrearPorProducto";

export async function generateMetadata({ params }: { params: Promise<{ entidad: string }> }) {
  return { title: obtenerEntidad((await params).entidad)?.titulo ?? "No encontrado" };
}

export default async function ListadoEntidadPagina({ params, searchParams }: { params: Promise<{ entidad: string }>; searchParams: Promise<FiltrosPagina> }) {
  const slug = (await params).entidad;
  const def = obtenerEntidad(slug);
  if (!def) notFound();
  const sp = await searchParams;
  // Flota se maneja en una sola pantalla con solapas; los lotes, dentro de cada campo.
  if (SOLAPA_DE_MAESTRO[slug]) redirect(`/flota?${new URLSearchParams({ solapa: SOLAPA_DE_MAESTRO[slug], ...(sp.q ? { q: sp.q } : {}), ...(sp.estado ? { estado: sp.estado } : {}) })}`);
  if (slug === "lotes") redirect("/campos");
  const u = await requerirPermisoPagina(permisoDe(def, "ver"));
  if (slug === "campanias" && tienePermiso(u, "campanias.crear")) {
    const cultivos = await prisma.cultivo.findMany({ where: { activo: true }, orderBy: { nombre: "asc" } });
    const hoy = new Date();
    const anio = hoy.getUTCMonth() >= 5 ? hoy.getUTCFullYear() : hoy.getUTCFullYear() - 1; // el ciclo agrícola arranca a mitad de año
    return (
      <>
        <CrearPorProducto cultivos={cultivos.map((c) => ({ valor: String(c.id), etiqueta: c.nombre }))} ciclo={`${anio}/${anio + 1}`} />
        <ListadoEntidad def={def} u={u} sp={sp} />
      </>
    );
  }
  // FB-203: traer a Cosechas los ingresos a planta propios que falten
  if (slug === "cosechas" && tienePermiso(u, "cosechas.editar"))
    return <ListadoEntidad def={def} u={u} sp={sp} acciones={<form action={traerCosechasAccion}><button className="btn-secundario">Traer de ingresos a planta</button></form>} />;
  return <ListadoEntidad def={def} u={u} sp={sp} />;
}

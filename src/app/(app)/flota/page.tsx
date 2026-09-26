import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad } from "@/lib/entidades/catalogo";
import { SOLAPAS_FLOTA_TODAS } from "@/lib/nav";
import { ListadoEntidad, type FiltrosPagina } from "@/components/ListadoEntidad";
import { SolapasFlota } from "@/components/SolapasFlota";

export const metadata = { title: "Flota" };

/** Flota en una sola pantalla: maestros (equipos, tractores, acoplados, maquinaria, choferes, documentación, gastos) y módulos de la Etapa 5. */
export default async function Flota({ searchParams }: { searchParams: Promise<FiltrosPagina & { solapa?: string }> }) {
  const u = await requerirUsuario();
  const sp = await searchParams;
  const visibles = SOLAPAS_FLOTA_TODAS.filter((s) => tienePermiso(u, s.permiso));
  if (!visibles.length) redirect("/sin-acceso");
  const actual = visibles.find((s) => s.slug && s.slug === sp.solapa) ?? (sp.solapa ? undefined : visibles[0]);
  if (!actual) redirect(visibles[0].href);
  if (!actual.slug) redirect(actual.href);
  const def = obtenerEntidad(actual.slug)!;
  return (
    <>
      <SolapasFlota permisos={u.permisos} actual={actual.href} />
      <ListadoEntidad def={def} u={u} sp={sp} fijos={{ solapa: actual.slug }} titulo={`Flota · ${actual.etiqueta}`} />
    </>
  );
}

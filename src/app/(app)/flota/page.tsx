import Link from "next/link";
import { redirect } from "next/navigation";
import { requerirUsuario, tienePermiso } from "@/lib/auth";
import { obtenerEntidad, permisoDe } from "@/lib/entidades/catalogo";
import { SOLAPAS_FLOTA } from "@/lib/nav";
import { ListadoEntidad, type FiltrosPagina } from "@/components/ListadoEntidad";

export const metadata = { title: "Flota" };

/** Flota en una sola pantalla: equipos completos, tractores, acoplados, maquinaria y choferes. */
export default async function Flota({ searchParams }: { searchParams: Promise<FiltrosPagina & { solapa?: string }> }) {
  const u = await requerirUsuario();
  const sp = await searchParams;
  const visibles = SOLAPAS_FLOTA.filter((s) => tienePermiso(u, permisoDe(obtenerEntidad(s.slug)!, "ver")));
  if (!visibles.length) redirect("/sin-acceso");
  const actual = visibles.find((s) => s.slug === sp.solapa) ?? visibles[0];
  const def = obtenerEntidad(actual.slug)!;
  return (
    <>
      <nav className="mb-5 flex flex-wrap gap-1 border-b border-gray-200" aria-label="Solapas de flota">
        {visibles.map((s) => (
          <Link
            key={s.slug}
            href={`/flota?solapa=${s.slug}`}
            className={`-mb-px border-b-2 px-4 py-2 font-titulo text-sm font-semibold uppercase tracking-wide ${s.slug === actual.slug ? "border-acento-500 text-marca-900" : "border-transparent text-gray-500 hover:text-marca-700"}`}
          >
            {s.etiqueta}
          </Link>
        ))}
      </nav>
      <ListadoEntidad def={def} u={u} sp={sp} fijos={{ solapa: actual.slug }} titulo={`Flota · ${actual.etiqueta}`} />
    </>
  );
}

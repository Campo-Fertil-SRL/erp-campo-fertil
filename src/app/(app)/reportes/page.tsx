import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { REPORTES, type ReporteDef } from "@/lib/reportes/catalogo";
import { Encabezado, Vacio } from "@/components/ui";

export const metadata = { title: "Reportes" };

export default async function Reportes() {
  const u = await requerirPermisoPagina("reportes.ver");
  const visibles = REPORTES.filter((r) => tienePermiso(u, r.permisos));
  const grupos = [...new Set(visibles.map((r) => r.grupo))];
  return (
    <>
      <Encabezado titulo="Reportes" subtitulo="Elegí un reporte, aplicá filtros, miralo en pantalla y descargalo en Excel (CSV) o PDF" />
      {!visibles.length && <Vacio>No tenés permiso para ver ningún reporte.</Vacio>}
      {grupos.map((g) => (
        <section key={g} className="mb-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">{g}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibles.filter((r: ReporteDef) => r.grupo === g).map((r) => (
              <Link key={r.id} href={`/reportes/${r.id}`} className="tarjeta block p-4 hover:border-marca-500">
                <p className="font-semibold text-marca-800">{r.nombre}</p>
                <p className="mt-1 text-sm text-gray-600">{r.descripcion}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

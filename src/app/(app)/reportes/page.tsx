import Link from "next/link";
import { requerirPermisoPagina, tienePermiso } from "@/lib/auth";
import { REPORTES, type ReporteDef } from "@/lib/reportes/catalogo";
import { Encabezado, Vacio } from "@/components/ui";
import { leerParams } from "@/lib/reportes/analisis";
import { ciclosDisponibles } from "@/lib/agro/arrendamiento";

export const metadata = { title: "Reportes" };

export default async function Reportes() {
  const u = await requerirPermisoPagina("reportes.ver");
  const visibles = REPORTES.filter((r) => tienePermiso(u, r.permisos));
  const grupos = [...new Set(visibles.map((r) => r.grupo))];
  // FB-307: todo en un solo Excel para analizar la empresa
  const puedeTodo = tienePermiso(u, "reportes.exportar");
  const def = leerParams({});
  const ciclos = puedeTodo ? [...new Set([def.ciclo, ...(await ciclosDisponibles())])].sort().reverse() : [];
  return (
    <>
      <Encabezado titulo="Reportes" subtitulo="Elegí un reporte, aplicá filtros, miralo en pantalla y descargalo en Excel (CSV) o PDF" />
      {puedeTodo && (
        <section className="tarjeta mb-6 border-marca-300 bg-marca-50/40 p-4">
          <h2 className="font-semibold text-marca-900">Descargar todo para análisis</h2>
          <p className="mb-3 text-sm text-gray-600">Un solo Excel con una hoja por tema: rentabilidad de camiones, flota y viajes; campos, lotes cosechados y sin cosechar; arrendamientos (total, pagado y lo que falta pagar); contratos de venta; stock de cereal; caja y bancos; deudas; stock y hacienda. Solo trae lo que tu usuario puede ver.</p>
          <form action="/api/analisis/exportar" method="get" className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col"><span className="text-xs text-gray-500">Transporte desde (mes)</span><input type="month" name="desde" defaultValue={def.desde} className="input w-auto" /></label>
            <label className="flex flex-col"><span className="text-xs text-gray-500">hasta (mes)</span><input type="month" name="hasta" defaultValue={def.hasta} className="input w-auto" /></label>
            <label className="flex flex-col"><span className="text-xs text-gray-500">Campaña agrícola</span><select name="ciclo" defaultValue={def.ciclo} className="input w-auto">{ciclos.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <button className="btn-primario">Descargar todo (Excel)</button>
            <span className="pb-2 text-xs text-gray-500">Puede tardar hasta un minuto.</span>
          </form>
        </section>
      )}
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

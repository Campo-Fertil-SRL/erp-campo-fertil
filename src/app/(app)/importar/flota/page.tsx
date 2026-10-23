import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { tienePermiso } from "@/lib/auth-core";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_KM } from "@/lib/flota/kmMensual";
import { MAX_FILAS_COMBUSTIBLE } from "@/lib/flota/importarCombustible";
import { ImportadorKm } from "../km-equipos/ImportadorKm";
import { ImportadorCombustible } from "../combustible/ImportadorCombustible";

export const metadata = { title: "Importar km y combustible" };

/** Una sola entrada del menú para las dos importaciones de Administración (FB-090): km por mes y cargas de combustible. */
export default async function ImportarFlota({ searchParams }: { searchParams: Promise<{ solapa?: string }> }) {
  const u = await requerirPermisoPagina(["km_equipos.editar", "combustible.importar"]);
  const solapas = [
    { clave: "km", titulo: "Km por camión y mes", permiso: "km_equipos.editar" },
    { clave: "combustible", titulo: "Cargas de combustible", permiso: "combustible.importar" },
  ].filter((s) => tienePermiso(u, s.permiso));
  const pedida = (await searchParams).solapa;
  const activa = solapas.find((s) => s.clave === pedida) ?? solapas[0];
  return (
    <>
      <Encabezado titulo="Importar km y combustible" subtitulo="Solo Administración · Excel (.xlsx) o CSV" />
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Qué importar">
        {solapas.map((s) => <Link key={s.clave} href={`/importar/flota?solapa=${s.clave}`} className={s.clave === activa.clave ? "btn-primario" : "btn-secundario"} aria-current={s.clave === activa.clave ? "page" : undefined}>{s.titulo}</Link>)}
      </nav>
      {activa.clave === "km" ? (
        <>
          <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
            <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-km-camiones.xlsx" download>planilla de km</a> o subí directamente el <b>informe diario del GPS</b> (Entidad, Fecha GPS, Distancia recorrida (km)). Para ver o corregir a mano: <Link className="font-medium text-marca-700 underline" href="/km-equipos">Km por mes</Link>.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Planilla mensual: <b>Mes</b>, <b>Camión</b> (interno, patente o nombre del equipo) y <b>Km</b>. Informe del GPS: suma la distancia de cada día por dominio y mes (una fila idéntica repetida se cuenta una vez).</li>
              <li>Si ese camión y mes ya tenían km, se reemplazan (se avisa antes). Hasta {MAX_FILAS_KM} filas.</li>
            </ul>
          </div>
          <ImportadorKm />
        </>
      ) : (
        <>
          <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
            <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-combustible.xlsx" download>planilla de combustible</a>. Las cargas sueltas se siguen cargando a mano en <Link className="font-medium text-marca-700 underline" href="/flota/combustible">Combustible</Link>.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Una fila por carga: <b>Día</b>, <b>Proveedor</b>, <b>Dominio</b> (patente o interno cargado en Flota), <b>Importe</b> y <b>Litros</b>. El precio por litro se calcula (importe ÷ litros). Hasta {MAX_FILAS_COMBUSTIBLE} filas.</li>
              <li>Un proveedor que no existe se da de alta (se avisa antes). No se duplica: la misma carga ya cargada o repetida en el archivo da error.</li>
            </ul>
          </div>
          <ImportadorCombustible />
        </>
      )}
    </>
  );
}

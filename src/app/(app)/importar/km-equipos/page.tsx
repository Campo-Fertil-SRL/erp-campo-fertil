import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_KM } from "@/lib/flota/kmMensual";
import { ImportadorKm } from "./ImportadorKm";

export const metadata = { title: "Importar km por camión" };

export default async function ImportarKm() {
  await requerirPermisoPagina("km_equipos.editar");
  return (
    <>
      <Encabezado titulo="Importar km por camión y mes" subtitulo={`Solo Administración · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_KM} filas`} volver="/km-equipos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-km-camiones.xlsx" download>planilla de km</a> (tiene una hoja «Cómo completar»). Si te faltó alguno, cargalo a mano en <a className="font-medium text-marca-700 underline" href="/km-equipos">Km por mes</a>.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Una fila por camión y mes: <b>Mes</b> (ej. 09/2026), <b>Camión</b> (interno, patente o nombre del equipo; los km van al tractor) y <b>Km</b> totales del mes. Opcional: <b>Observaciones</b>.</li>
          <li>También acepta el <b>informe diario del GPS</b> tal como sale (Entidad, Fecha GPS, Distancia recorrida (km)): suma los km de cada día por camión y mes. La «Entidad» tiene que ser la patente cargada en Flota.</li>
          <li>Si ese camión y mes ya tenían km, se <b>reemplazan</b> (se avisa en la vista previa y queda en la auditoría).</li>
          <li>El estado de resultados de camiones usa estos km (y los litros cargados) para el indicador litros/km.</li>
        </ul>
      </div>
      <ImportadorKm />
    </>
  );
}

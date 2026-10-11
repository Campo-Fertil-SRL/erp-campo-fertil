import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";
import { ImportadorAgro } from "../campos/ImportadorAgro";

export const metadata = { title: "Importar lotes por campaña" };

export default async function ImportarLotes() {
  await requerirPermisoPagina("lotes.crear");
  return (
    <>
      <Encabezado titulo="Importar lotes por campaña" subtitulo={`Agricultura y ganadería · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_CAMPOS_LOTES} filas`} volver="/campos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-lotes-por-campania.xlsx" download>planilla de lotes por campaña</a> (tiene una hoja «Cómo completar»). Los campos tienen que estar cargados antes: <a className="font-medium text-marca-700 underline" href="/importar/campos">Importar campos</a>.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Una fila por lote y por campaña: <b>Campaña</b> (ej. 2026/2027), <b>Campo</b>, <b>Lote</b>, <b>Hectáreas</b> y <b>Uso</b> (Agricultura o Ganadería); en agricultura, el <b>Cultivo</b>.</li>
          <li>El mismo lote puede ser Ganadería en una campaña y Agricultura en otra.</li>
          <li>Si en una campaña un lote tiene dos cosechas (ej. trigo y después soja), van dos filas con el mismo lote: ocupan la misma tierra y el costo del lote se reparte entre las dos.</li>
          <li>El costo del campo se reparte solo entre los lotes según las hectáreas que usa cada uno; las hectáreas que no estén en ningún lote quedan como <b>sin usar</b>.</li>
          <li>Si se vuelve a importar, no se duplica: se actualizan las hectáreas.</li>
        </ul>
      </div>
      <ImportadorAgro tipo="lotes" />
    </>
  );
}

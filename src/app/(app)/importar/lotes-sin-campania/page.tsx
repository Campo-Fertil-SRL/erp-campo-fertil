import Link from "next/link";
import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";
import { ImportadorLotesSueltos } from "./ImportadorLotesSueltos";

export const metadata = { title: "Importar lotes" };

export default async function ImportarLotesSinCampania() {
  await requerirPermisoPagina("lotes.crear");
  return (
    <>
      <Encabezado titulo="Importar lotes" subtitulo={`Solo los lotes, sin campaña · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_CAMPOS_LOTES} filas`} volver="/lotes" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-lotes.xlsx" download>planilla de lotes</a> (tiene una hoja «Cómo completar»). Una fila por lote. Columnas: <b>Lote</b> (obligatoria), <b>Campo</b> (como figure en tu planilla, opcional), <b>Hectáreas</b>, <b>Hectáreas productivas</b> y <b>Observaciones</b>. Los campos tienen que estar cargados antes: <Link className="font-medium text-marca-700 underline" href="/importar/campos">Importar campos</Link>.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Si el nombre del campo de la planilla no coincide con el del sistema, en la vista previa elegís a qué campo corresponde (una vez por nombre, o lote por lote).</li>
          <li>Si el lote ya existe en ese campo, no se duplica: se completa lo que le falte (no se pisa lo cargado).</li>
          <li>Los cultivos y la ganadería de cada campaña se cargan después en <Link className="font-medium text-marca-700 underline" href="/importar/lotes">Importar lotes por campaña</Link>.</li>
          <li>Si un lote quedó en un campo equivocado, se corrige en <Link className="font-medium text-marca-700 underline" href="/campos/lotes">Pasar lotes a otro campo</Link>.</li>
        </ul>
      </div>
      <ImportadorLotesSueltos />
    </>
  );
}

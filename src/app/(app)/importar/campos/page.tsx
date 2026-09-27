import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS, cicloActual } from "@/lib/agro/importarCampos";
import { ImportadorCampos } from "./ImportadorCampos";

export const metadata = { title: "Importar campos y lotes" };

export default async function ImportarCampos() {
  await requerirPermisoPagina(["campos.crear"]);
  return (
    <>
      <Encabezado titulo="Importar campos y lotes" subtitulo={`Tu planilla de Excel (.xlsx) o CSV, aunque falten datos · hasta ${MAX_FILAS_CAMPOS} filas`} volver="/campos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Para completar lo que ya está cargado: <a className="font-medium text-marca-700 underline" href="/api/exportar/campos">descargá tus campos y lotes</a> (el mismo archivo que da “Exportar” en Campos y lotes), agregá filas con los lotes que faltan y volvé a subirlo acá. Lo que ya existe no se duplica. También sirve la <a className="font-medium text-marca-700 underline" href="/api/planilla-carga">planilla de carga completa</a> (se lee la hoja «Campos y lotes»).</p>
        <p>Una fila por lote (o por cultivo del lote). Se reconocen solas estas columnas, aunque no tengan título:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Campo / lote</b>: “EL RINCON 1”, “EL RINCON 2”… se cargan como el campo <i>El Rincon</i> con los lotes 1, 2… (o columnas separadas “Campo” y “Lote”).</li>
          <li><b>Hectáreas</b> del lote, <b>Ubicación</b> e <b>Ing. agrónomo</b> (queda asignado al campo para su comisión).</li>
          <li><b>Propio / arrendado</b> (tenencia del campo), <b>Propietario</b> y <b>Vencimiento contrato</b> (dd/mm/aaaa) para los arrendados.</li>
          <li><b>Cultivo</b> (ej. TRIGO): se carga como sembrado en la campaña “Trigo {cicloActual()}”, salvo que haya una columna <b>Campaña</b>.</li>
          <li><b>Ganado</b>: si dice GANADO, esas hectáreas quedan con ganado desde hoy (o desde la fecha de una columna “Desde”). Si un lote tiene cultivo y ganado, agregá una columna “Ha ganado” con el número. Cuando el ganado salga, se carga la fecha en la ficha del campo y el lote queda libre para sembrar.</li>
        </ul>
        <p>Si falta algún dato (hectáreas, agrónomo…) igual se importa y la ficha queda marcada <b>para completar</b>. Si el campo o el lote ya existen, solo se completan los datos vacíos.</p>
      </div>
      <ImportadorCampos />
    </>
  );
}

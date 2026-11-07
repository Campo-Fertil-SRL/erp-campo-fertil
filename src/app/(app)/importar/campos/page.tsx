import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";
import { ImportadorAgro } from "./ImportadorAgro";

export const metadata = { title: "Importar campos" };

export default async function ImportarCampos() {
  await requerirPermisoPagina("campos.crear");
  return (
    <>
      <Encabezado titulo="Importar campos" subtitulo={`Solo el campo y su arrendamiento · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_CAMPOS_LOTES} filas`} volver="/campos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-campos.xlsx" download>planilla de campos</a> (tiene una hoja «Cómo completar»). Los lotes van aparte: <a className="font-medium text-marca-700 underline" href="/importar/lotes-sin-campania">Importar lotes</a> (solo los lotes, eligiendo a qué campo corresponde cada uno) y <a className="font-medium text-marca-700 underline" href="/importar/lotes">Importar lotes por campaña</a> (cultivos y ganadería).</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Obligatoria: solo <b>Campo</b>. Si faltan <b>Hectáreas totales</b>, <b>Tenencia</b> (Propio o Alquilado), <b>Forma del arrendamiento</b> o <b>Valor por ha</b>, el campo se importa igual y queda «a revisar» para completarlo después (lo que esté mal escrito sí hay que corregirlo).</li>
          <li><b>Monto por ha</b>: con <b>Moneda</b> (Pesos o USD). <b>Grano por ha</b>: quintales por ha y el <b>Grano</b> (Soja, Maíz, Trigo, Girasol o Sorgo), valuado con la pizarra de Rosario del día de cada pago. <b>Kilos de carne por ha</b>: valuado con el precio de la carne.</li>
          <li>En un campo <b>propio</b>, la forma y el valor son el <b>valor estimado</b> del campo (como si se alquilara).</li>
          <li>Si el campo ya existe, se actualiza con los datos del archivo (las celdas vacías no borran nada). Queda registrado en la auditoría.</li>
        </ul>
      </div>
      <ImportadorAgro tipo="campos" />
    </>
  );
}

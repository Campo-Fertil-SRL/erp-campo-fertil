import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_GASTOS } from "@/lib/flota/importarGastos";
import { ImportadorGastos } from "./ImportadorGastos";

export const metadata = { title: "Importar gastos de flota" };

export default async function ImportarGastosFlota() {
  await requerirPermisoPagina("gastos_flota.crear");
  return (
    <>
      <Encabezado titulo="Importar gastos de flota" subtitulo={`Leyes sociales, seguros, patentes, rastreo, revisión técnica y otros · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_GASTOS} filas`} volver="/gastos-flota" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Usá la <a className="font-medium text-marca-700 underline" href="/plantillas/planilla-gastos-flota.xlsx" download>planilla de gastos</a> (tiene una hoja «Cómo completar»). Si te faltó alguno, cargalo a mano en <a className="font-medium text-marca-700 underline" href="/gastos-flota/nuevo">Gastos de flota → Nuevo</a>.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Una fila por gasto: <b>Fecha</b>, <b>Camión</b> (interno o patente), <b>Tipo de gasto</b> (Leyes sociales, Seguro, Patente, Rastreo satelital, Revisión técnica u Otros) e <b>Importe</b>. Opcionales: <b>N° de factura</b> (si el gasto lleva factura) y <b>Descripción</b>.</li>
          <li>El gasto entra en el estado de resultados de ese camión, en el mes de la fecha. Los de un acoplado van al tractor con el que viajó ese mes.</li>
          <li>No se duplica: una factura ya cargada para ese camión, o el mismo camión, fecha, tipo e importe, da error.</li>
        </ul>
      </div>
      <ImportadorGastos />
    </>
  );
}

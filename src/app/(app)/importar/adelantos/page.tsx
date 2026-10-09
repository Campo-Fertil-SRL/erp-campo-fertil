import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_ADELANTOS } from "@/lib/choferes/importarAdelantos";
import { ImportadorAdelantos } from "./ImportadorAdelantos";

export const metadata = { title: "Importar adelantos" };

export default async function ImportarAdelantos() {
  await requerirPermisoPagina("adelantos.crear");
  return (
    <>
      <Encabezado titulo="Importar adelantos a choferes" subtitulo={`Tu planilla de Excel (.xlsx) o CSV · hasta ${MAX_FILAS_ADELANTOS} adelantos por archivo`} volver="/adelantos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p>Una fila por adelanto, con estas columnas (en cualquier orden): <b>Fecha</b>, <b>Chofer</b>, <b>Importe</b> y <b>Concepto</b>. Todas obligatorias.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>El <b>chofer</b> tiene que estar cargado en Choferes (apellido y nombre, o solo el apellido si no se repite).</li>
          <li>Cada adelanto queda en la <b>cuenta corriente</b> del chofer con su fecha y se descuenta cuando se le paga (orden de pago).</li>
          <li>No se duplica: si ya hay un adelanto del mismo chofer con la misma fecha e importe, esa fila no se importa.</li>
        </ul>
      </div>
      <ImportadorAdelantos />
    </>
  );
}

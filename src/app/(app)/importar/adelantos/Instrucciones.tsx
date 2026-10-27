import { MAX_FILAS_ADELANTOS } from "@/lib/choferes/importarAdelantos";

/** Cómo tiene que ser la planilla de adelantos (se muestra en la pantalla de Adelantos, FB-105). */
export function InstruccionesAdelantos() {
  return (
    <div className="mb-3 space-y-2 text-sm text-gray-700">
      <p>Tu planilla de Excel (.xlsx) o CSV, hasta {MAX_FILAS_ADELANTOS} adelantos por archivo. Una fila por adelanto, con estas columnas (en cualquier orden): <b>Fecha</b>, <b>Chofer</b>, <b>Importe</b> y <b>Concepto</b>. Todas obligatorias.</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>El <b>chofer</b> tiene que estar cargado en Choferes (apellido y nombre, o solo el apellido si no se repite).</li>
        <li>Cada adelanto queda en la <b>cuenta corriente</b> del chofer con su fecha y se descuenta cuando se le paga (orden de pago).</li>
        <li>No se duplica: si ya hay un adelanto del mismo chofer con la misma fecha e importe, esa fila no se importa.</li>
      </ul>
    </div>
  );
}

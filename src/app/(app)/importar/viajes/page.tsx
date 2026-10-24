import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_VIAJES } from "@/lib/viajes/importar";
import { ImportadorViajes } from "./ImportadorViajes";

export const metadata = { title: "Importar viajes" };

export default async function ImportarViajes() {
  await requerirPermisoPagina("viajes.crear");
  return (
    <>
      <Encabezado titulo="Importar viajes ya realizados" subtitulo={`Tu planilla de Excel (.xlsx) o CSV · hasta ${MAX_FILAS_VIAJES} viajes por archivo`} volver="/viajes" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p>Una fila por viaje. Las columnas se reconocen por su título (en cualquier orden):</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Fecha</b>, <b>Cliente</b>, <b>Chofer</b>, <b>Kilos</b> (de descarga) y <b>Tarifa</b> ($ por tonelada): obligatorias.</li>
          <li><b>Cereal</b>, <b>Origen</b>, <b>Destino</b>, <b>Kilómetros</b> y <b>Carta de porte</b>: opcionales. Sin origen o destino, el viaje queda «sin especificar».</li>
          <li><b>Mercadería propia</b> (opcional): con <b>Campo</b> (y <b>Lote</b>) el viaje se marca como grano propio de ese lote. <b>Merma %</b> (humedad + basura) o <b>Kilos netos</b> (lo que queda después del secado y la limpieza): se carga uno y el otro se calcula; es la base del ingreso del lote.</li>
          <li>El <b>chofer</b> tiene que estar cargado en Choferes (apellido y nombre, o solo el apellido si no se repite). La <b>unidad</b> (tractor + acoplado) se toma de la que tiene asignada ese chofer.</li>
          <li>Con unidad, el viaje entra <b>Finalizado</b> y queda listo para liquidar. Si el chofer no tiene unidad, queda <b>Pendiente</b> hasta asignarla en el viaje.</li>
          <li>Importe = toneladas × tarifa. Al chofer se le toma la misma tarifa y su comisión es el % de su ficha (con sueldo fijo, sin comisión).</li>
          <li>Clientes, cereales y lugares que no existan se crean solos (marcados para completar). Un N° de carta de porte o remito ya cargado <b>para el mismo cliente</b> no se vuelve a importar (el mismo número con otro cliente sí se importa).</li>
          <li><b>Podés volver a subir la planilla completa</b>: los viajes ya cargados (misma carta de porte y cliente, o sin carta de porte con la misma fecha, chofer y toneladas) no se duplican, pero se les <b>completan los datos que les falten</b> (km, tarifa, carta de porte, cereal, origen y destino, campo y lote, neto, observaciones). Nunca se pisa un dato ya cargado: si la planilla trae otro valor, se avisa. La tarifa no se completa en un viaje ya facturado.</li>
        </ul>
      </div>
      <ImportadorViajes />
    </>
  );
}

import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";
import { ImportadorInsumos } from "./ImportadorInsumos";

export const metadata = { title: "Importar insumos" };

/** FB-308: insumos agrícolas con código, precios y stock por depósito. */
export default async function ImportarInsumos() {
  await requerirPermisoPagina("insumos.crear");
  return (
    <>
      <Encabezado titulo="Importar insumos" subtitulo={`Código, producto, grupo, precios y cantidad por depósito · Excel (.xlsx) o CSV · hasta ${MAX_FILAS_CAMPOS_LOTES} filas`} volver="/insumos" />
      <div className="tarjeta mb-5 space-y-2 p-4 text-sm text-gray-700">
        <p className="rounded-md bg-marca-50 p-2">Descargá la <a className="font-medium text-marca-700 underline" href="/api/plantilla-insumos">planilla de insumos</a>: trae los insumos que ya están cargados y una columna por cada depósito. Completala y subila acá. También sirve la planilla del proveedor si tiene las columnas <b>Artículo</b> (código), <b>Denominación</b> y <b>Grupo</b>.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Obligatorios: <b>Producto</b> (o Denominación) y, si el insumo es nuevo, el <b>Grupo</b> (coadyuvantes, fertilizantes, herbicidas, fungicidas, insecticidas, inoculantes / curasemillas, semillas o varios).</li>
          <li><b>Código</b>: el del artículo (ej. H00010). Con él se reconoce el insumo cuando volvés a subir la planilla. Sin código, se busca por el nombre.</li>
          <li><b>Unidad</b>: si falta, el insumo queda en <b>unidad (envase)</b>: la cantidad cuenta bidones, bolsas o cajas (ej. 427 de «x 5lt» son 427 bidones).</li>
          <li>También sirve el <b>inventario con un renglón por producto y depósito</b> (Artículo, Denominación, Ex. física, Depósito, Grupo, Costo, Venta): se juntan los renglones de cada producto. Si los títulos dicen USD, los precios se toman en dólares.</li>
          <li><b>Precio de costo</b> y <b>Precio de venta</b>, con la <b>Moneda</b> (pesos o USD).</li>
          <li><b>Una columna por depósito (sucursal)</b> con la cantidad: queda como el stock de ese depósito (si sube, entra la diferencia al precio de costo; si baja, sale como ajuste). Celda vacía = no se toca. Un depósito que no existe se crea.</li>
          <li>Los renglones repetidos (mismo código y producto) se importan una sola vez.</li>
        </ul>
      </div>
      <ImportadorInsumos />
    </>
  );
}

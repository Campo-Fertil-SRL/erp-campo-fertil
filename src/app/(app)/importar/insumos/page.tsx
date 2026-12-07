import { requerirPermisoPagina } from "@/lib/auth";
import { Encabezado } from "@/components/ui";
import { MAX_FILAS_CAMPOS_LOTES } from "@/lib/agro/importarCamposLotes";
import { ImportadorInsumos } from "./ImportadorInsumos";
import { resumenBorrarStockInsumos } from "@/lib/agro/borrarStockInsumos";
import { borrarStockInsumosAccion } from "./acciones";

export const metadata = { title: "Importar insumos" };

/** FB-308: insumos agrícolas con código, precios y stock por depósito. */
export default async function ImportarInsumos({ searchParams }: { searchParams: Promise<{ borrado?: string }> }) {
  const u = await requerirPermisoPagina("insumos.crear");
  const sp = await searchParams;
  // FB-336: borrar el stock de los insumos para volver a importar (solo administradores)
  const res = u.rolCodigo === "ADMINISTRADOR" ? await resumenBorrarStockInsumos() : null;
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
      {res && (
        <details id="borrar-stock" className="tarjeta mb-5 border border-red-200 p-4" open={!!sp.borrado}>
          <summary className="cursor-pointer text-sm font-semibold text-red-800">Borrar el stock de los insumos (para volver a importar el inventario) · solo administradores</summary>
          {sp.borrado && <p className={`mt-2 text-sm ${sp.borrado.startsWith("Error") ? "text-red-700" : "text-green-700"}`}>{sp.borrado}</p>}
          <p className="mt-2 text-sm text-gray-700">Borra <b>definitivamente</b> el stock de los insumos agrícolas: saldos por depósito, lotes y movimientos. <b>Los productos quedan</b> (nombre, código, grupo y precios). Los saldos y lotes borrados quedan copiados en la Auditoría. Antes de borrar, hacé un backup.</p>
          <p className="mt-2 text-sm">{res.insumos ? <>Se borraría el stock de <b>{res.insumos} insumos</b> · {res.unidades.toLocaleString("es-AR")} unidades · {res.movimientos} movimientos.</> : "No hay stock de insumos para borrar."}</p>
          {res.omitidos.length > 0 && (
            <div className="mt-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
              <b>No se tocan {res.omitidos.length} insumo(s) que ya se usaron</b> (para no romper la labor, la compra o la entrega):
              <ul className="mt-1 list-disc pl-5 text-xs">{res.omitidos.map((o) => <li key={o.nombre}>{o.nombre}: {o.motivo}</li>)}</ul>
            </div>
          )}
          {res.insumos > 0 && (
            <form action={borrarStockInsumosAccion} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="esperados" value={res.insumos} />
              <label className="block text-sm"><span className="etiqueta">Para confirmar, escribí {res.insumos}</span><input name="confirmacion" inputMode="numeric" autoComplete="off" className="input w-40" required /></label>
              <button className="btn-peligro">Borrar el stock de {res.insumos} insumos</button>
            </form>
          )}
        </details>
      )}
      <ImportadorInsumos />
    </>
  );
}

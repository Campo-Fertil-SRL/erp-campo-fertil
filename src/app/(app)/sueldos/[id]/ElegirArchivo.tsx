"use client";
// FB-420: antes de bajar el archivo del banco se elige a quiénes incluir (por defecto, todos los que tienen importe y CBU).
import { useState } from "react";
import { VentanaEmergente } from "@/components/VentanaEmergente";

export type FilaArchivo = { linea: number; nombre: string; legajo: string; importe: number; cbu: boolean };
const $ = (v: number) => `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ElegirArchivo({ etiqueta, titulo, href, filas, clase = "btn-secundario" }: { etiqueta: React.ReactNode; titulo: string; href: string; filas: FilaArchivo[]; clase?: string }) {
  const posibles = filas.filter((f) => f.importe > 0 && f.cbu);
  const [sel, setSel] = useState<Record<number, boolean>>(() => Object.fromEntries(posibles.map((f) => [f.linea, true])));
  const elegidas = posibles.filter((f) => sel[f.linea]);
  const total = elegidas.reduce((a, f) => a + f.importe, 0);
  const url = `${href}&${elegidas.map((f) => `l=${f.linea}`).join("&")}`;
  return (
    <VentanaEmergente etiqueta={etiqueta} titulo={titulo} clase={clase}>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="text-marca-700 underline" onClick={() => setSel(Object.fromEntries(posibles.map((f) => [f.linea, true])))}>Tildar todos</button>
        <button type="button" className="text-marca-700 underline" onClick={() => setSel({})}>Destildar todos</button>
        <span className="text-gray-600">{elegidas.length} de {posibles.length} · <b>{$(total)}</b></span>
      </div>
      <div className="max-h-[60vh] overflow-y-auto">
        <table className="tabla text-sm">
          <thead><tr><th /><th>Legajo</th><th>Empleado</th><th className="text-right">Importe</th></tr></thead>
          <tbody>{filas.filter((f) => f.importe > 0).map((f) => (
            <tr key={f.linea} className={f.cbu ? "" : "text-gray-400"}>
              <td>{f.cbu && <input type="checkbox" checked={!!sel[f.linea]} onChange={(e) => setSel({ ...sel, [f.linea]: e.target.checked })} aria-label={`Incluir a ${f.nombre}`} />}</td>
              <td>{f.legajo}</td><td>{f.nombre}{!f.cbu && <span className="ml-1 text-xs text-red-700">sin CBU</span>}</td>
              <td className="text-right">{$(f.importe)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-3 flex justify-end">
        {elegidas.length ? <a href={url} className="btn-primario">Bajar archivo · {elegidas.length} · {$(total)}</a>
          : !posibles.length ? <span className="text-sm text-red-700">Ninguno tiene el CBU cargado: sin CBU no pueden ir en el archivo del banco. Cargalo en Sueldos → Empleados (ficha de cada uno → CBU) y volvé a bajarlo.</span>
          : <span className="text-sm text-gray-500">Tildá al menos uno</span>}
      </div>
    </VentanaEmergente>
  );
}
